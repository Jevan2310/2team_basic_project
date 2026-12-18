import { DurableObject } from 'cloudflare:workers';
import { runWith } from '../env.js';
import { verifyToken, findUserById, findAuthUser, sessionValid } from '../modules/auth/auth.service.js';
import { isSecurityLocked } from '../modules/security/securityGate.js';
import { rpFromOrigin } from '../modules/security/passkey.service.js';
import { sessionOverReason } from '../modules/auth/session.service.js';
import { randomHex } from '../lib/crypto.js';
import { registerChatHandlers } from './chat.handlers.js';
import { getIo } from './io.js';
import app from '../app.js';
import { sqlDb } from '../tenant/sqlDb.js';
import { prefixedBucket } from '../tenant/r2Prefix.js';
import { MIGRATIONS } from '../tenant/migrations.js';
import { importLegacy } from '../tenant/legacyImport.js';
import { LEGACY } from '../tenant/platform.js';
import { readTenant, isBootstrap, verifiedEmailOf } from '../tenant/route.js';
import { runScheduledTasks } from '../tenant/scheduled.js';

// ── 회사 객체 (멀티 테넌시, 2026-12-18) ──
// 회사 하나 = 이 Durable Object 하나 (이름 company:<회사 코드>, tenant/route.js). 클래스 이름은 배포 설정을 안 바꾸려고 예전 그대로 Realtime.
// 이 객체 안에 세 가지가 같이 있다
//   1) 그 회사 DB — 객체 안의 SQLite (D1 대신). 깰 때 migrations/ 중 아직 안 넣은 것을 넣음 (migrate)
//      첫 회사(TechUP)는 처음 깰 때 예전 D1 데이터를 가져옴 (tenant/legacyImport.js)
//   2) 그 회사 API — index.js 가 넘긴 /api 요청을 app.js 로 처리. env.DB = 이 DB, env.FILES = R2 의 회사 폴더 (companyEnv)
//   3) 그 회사 실시간 — 아래 설명 그대로 (예전에는 회사 구분 없이 객체 하나가 모든 접속을 받았음)
//
// ── 실시간 서버 (Socket.IO 대신 순수 WebSocket + Durable Object) ──
// 접속한 모든 탭의 WebSocket 을 이 객체 하나가 받는다. 이벤트 이름·모양은 Socket.IO 때와 같다 (docs/소켓-이벤트.md)
//
// 주고받는 글 (JSON 한 줄)
//   화면 → 서버  { t: 'auth', token }                       연결 직후 로그인 표
//                { t: 'emit', e: '이벤트', d: 데이터, id? }  id 가 있으면 응답(ack)을 기다리는 것
//   서버 → 화면  { t: 'hello', sid }                         로그인 확인 끝 (= Socket.IO 의 connect)
//                { t: 'event', e, d }                        서버가 보낸 이벤트
//                { t: 'ack', id, d }                         응답
//                { t: 'connect_error', message }             'unauthorized'(로그아웃) / 'server_busy'(잠시 뒤 다시)
//   'ping' → 'pong' 은 객체를 깨우지 않고 Cloudflare 가 바로 답한다 (연결 살아 있는지 확인용)
//
// Hibernation: 할 일이 없으면 객체가 잠들어도 연결은 유지된다. 그래서 소켓마다 필요한 값
// (누구인지 userId, 보고 있는 방 rooms, 소켓 id)은 serializeAttachment 로 소켓에 붙여 둔다 (2KB 까지)
// 사람 정보를 기억해 두는 시간 (위 userCache 설명)
const USER_CACHE_MS = 30_000;
// 이만큼 'ping' 이 없으면 접속 중으로 치지 않음. 화면은 25초마다 보내지만(client lib/socket.js), 뒤에 가려진 탭은 브라우저가 1분에 한 번으로 늦춤 → 넉넉히
const ALIVE_MS = 150_000;

export class Realtime extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // 이벤트마다 DB 에서 사람 정보를 다시 읽던 것을 잠깐 기억해 둔다 (userId → { user, at }).
    // 배포 환경은 DB 왕복이 느려서, 메시지 하나 보낼 때마다 한 번씩 더 기다리는 게 체감 지연이 됐다.
    // - USER_CACHE_MS 가 지나면 다시 읽는다 (지워진 계정은 늦어도 그 시간 안에 끊김)
    // - 프로필이 바뀌면 user:updated 를 이 객체가 뿌리므로 그때 바로 지운다 (broadcast 참고)
    // - 객체가 잠들었다 깨면(Hibernation) 메모리가 비므로 그냥 다시 읽는다
    this.userCache = new Map();
    this.db = sqlDb(ctx.storage);
    this.company = null; // { slug, name } — 처음 요청 때 저장해 두고, 잠들었다 깨면 저장소에서 다시 읽음
    this.envCache = null;
    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
      const saved = this.meta('company');
      if (saved) this.company = JSON.parse(saved);
    });
  }

  // ── 회사 DB ──
  meta(key) {
    return this.ctx.storage.sql.exec('SELECT value FROM _tenant_meta WHERE key = ?', key).toArray()[0]?.value ?? null;
  }
  setMeta(key, value) {
    this.ctx.storage.sql.exec('INSERT INTO _tenant_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  // migrations/ 중 아직 안 넣은 파일을 순서대로 (파일마다 트랜잭션 — 실패하면 그 파일만 되돌리고 오류)
  migrate() {
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS _tenant_meta (key TEXT PRIMARY KEY, value TEXT)');
    sql.exec("CREATE TABLE IF NOT EXISTS _tenant_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')))");
    const done = new Set(sql.exec('SELECT name FROM _tenant_migrations').toArray().map((r) => r.name));
    for (const [name, text] of MIGRATIONS) {
      if (done.has(name)) continue;
      this.ctx.storage.transactionSync(() => {
        sql.exec(text);
        sql.exec('INSERT INTO _tenant_migrations (name) VALUES (?)', name);
      });
    }
  }

  // 요청마다 index.js 가 알려 준 회사와 이 객체의 회사가 같은지 확인 (처음이면 저장). 첫 회사는 예전 데이터를 한 번 가져옴
  async ensureCompany(company) {
    if (!company?.slug) throw new Error('회사 정보 없이 회사 객체를 불렀어요.');
    if (this.company && this.company.slug !== company.slug) throw new Error(`다른 회사 객체예요. (${this.company.slug} ≠ ${company.slug})`);
    if (!this.company || this.company.name !== company.name) {
      this.company = { slug: company.slug, name: company.name };
      this.setMeta('company', JSON.stringify(this.company));
      this.envCache = null;
    }
    if (company.slug === LEGACY.slug && !this.meta('legacy_imported') && this.env.DB) {
      await this.ctx.blockConcurrencyWhile(async () => {
        if (this.meta('legacy_imported')) return; // 기다리는 사이 다른 요청이 끝냄
        const result = await importLegacy(this.env.DB, this.ctx.storage);
        this.setMeta('legacy_imported', JSON.stringify({ at: new Date().toISOString(), ...result }));
        console.log(`[${company.slug}] 예전 D1 데이터를 가져옴`, JSON.stringify(result));
      });
    }
  }

  // 이 회사 요청에서 쓰는 env: DB 는 이 객체 DB, FILES 는 R2 의 회사 폴더 (첫 회사는 예전 파일 그대로 폴더 없이)
  //   PLATFORM_DB: 예전 D1 = 회사 목록 · 계정 전체 사용량 (tenant/platform.js)
  //   DEV_EXEC: 개발용 SQL (app.js 의 /api/_dev/sql, DEV_SQL=1 일 때만)
  companyEnv() {
    if (this.envCache) return this.envCache;
    const { slug } = this.company;
    this.envCache = {
      ...this.env,
      DB: this.db,
      PLATFORM_DB: this.env.DB,
      FILES: prefixedBucket(this.env.FILES, slug === LEGACY.slug ? '' : `c/${slug}/`),
      DEV_EXEC: this.env.DEV_SQL === '1' ? (text) => this.ctx.storage.sql.exec(text).toArray() : undefined,
    };
    return this.envCache;
  }

  // Hono 가 쓰는 executionCtx 자리
  execCtx() {
    return { waitUntil: (p) => this.ctx.waitUntil?.(p), passThroughOnException() {} };
  }

  // 사람 정보 (짧게 기억해 둔 것이 있으면 그것, 없거나 오래됐으면 DB 에서)
  async cachedUser(userId) {
    const hit = this.userCache.get(userId);
    if (hit && Date.now() - hit.at < USER_CACHE_MS) return hit.user;
    const user = await findUserById(userId);
    if (user) this.userCache.set(userId, { user, at: Date.now() });
    else this.userCache.delete(userId);
    return user;
  }

  // 같은 요청 안에서 getEnv()·getIo()·getCompany() 가 이 회사 것을 쓰게
  run(fn) {
    if (!this.company) throw new Error('회사가 정해지지 않은 객체예요.');
    return runWith({ env: this.companyEnv(), ctx: this.execCtx(), realtime: this, company: this.company }, fn);
  }

  // index.js 가 넘긴 요청: WebSocket 이면 실시간 연결, 아니면 이 회사 API (app.js)
  async fetch(request) {
    await this.ensureCompany(readTenant(request));
    if (request.headers.get('Upgrade') !== 'websocket') {
      if (isBootstrap(request)) return this.run(() => this.bootstrapOwner(request));
      return this.run(() => app.fetch(request, this.companyEnv(), this.execCtx()));
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // origin · self: 보안 등록 필수에서 "지금 주소의 패스키" 를 셀 때 (2026-12-18)
    server.serializeAttachment({ sid: randomHex(8), userId: null, rooms: [], at: Date.now(), origin: request.headers.get('Origin'), self: new URL(request.url).origin });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    return this.run(async () => {
      const att = ws.deserializeAttachment() ?? {};
      if (msg?.t === 'auth') return this.authenticate(ws, att, msg.token);
      if (msg?.t !== 'emit' || typeof msg.e !== 'string') return;
      if (!att.userId) return this.fail(ws, 'unauthorized');
      await this.dispatch(ws, att, msg);
    });
  }

  async authenticate(ws, att, token) {
    let claims;
    try {
      claims = await verifyToken(token);
    } catch {
      return this.fail(ws, 'unauthorized');
    }
    try {
      const found = await findAuthUser(claims.userId, claims.sid);
      if (!found) return this.fail(ws, 'unauthorized');
      // 중복 로그인 (0015): 다른 곳에서 새로 로그인해서 무효가 된 토큰이면 거절 → 화면이 "다른 곳에서 로그인" 안내 후 로그아웃
      // 로그아웃했거나(ended) 관리자가 로그아웃시킨(forced) 토큰이면 그 이유로 (2026-12-17)
      if (!sessionValid(found, claims.sid)) {
        const reason = await sessionOverReason(claims.sid);
        return this.fail(ws, reason === 'ended' ? 'unauthorized' : `session_${reason}`);
      }
      const { user } = found;
      // 보안 등록 필수 (2026-12-18): 서약 + 수단 하나 이상이 없으면 실시간 연결도 거절 → 화면이 보안 설정으로
      let rpID = null;
      try {
        rpID = rpFromOrigin(att.origin, att.self).rpID;
      } catch {
        rpID = null;
      }
      if (await isSecurityLocked(user, rpID)) return this.fail(ws, 'security_required');
      // tokenSid: 이 소켓이 어느 로그인(세션)으로 붙었는지 → 새 로그인 때 예전 세션 소켓만 골라 끊는다 (broadcast 참고)
      ws.serializeAttachment({ ...att, userId: user.id, tokenSid: claims.sid, rooms: [] });
      send(ws, { t: 'hello', sid: att.sid, message: `${user.nickname}님 소켓 연결 성공` });
    } catch (err) {
      console.error('[realtime] 로그인 확인 실패', err);
      this.fail(ws, 'server_busy');
    }
  }

  fail(ws, message) {
    send(ws, { t: 'connect_error', message });
    try {
      ws.close(message === 'unauthorized' || message.startsWith('session_') || message === 'security_required' ? 4001 : 1011, message);
    } catch {
      // 이미 닫힘
    }
  }

  // 화면이 보낸 이벤트 하나 처리. 핸들러 코드는 Socket.IO 때 모양 그대로 (socket.on / socket.join / ack)
  async dispatch(ws, att, msg) {
    const user = await this.cachedUser(att.userId); // 이름·부서 변경은 user:updated 때 바로 반영, 지워진 계정은 USER_CACHE_MS 안에 끊음
    if (!user) return this.fail(ws, 'unauthorized');

    const handlers = new Map();
    const socket = {
      id: att.sid,
      data: { user },
      on: (event, fn) => handlers.set(event, fn),
      join: (room) => this.updateRooms(ws, (rooms) => [...new Set([...rooms, roomNumber(room)])]),
      leave: (room) => this.updateRooms(ws, (rooms) => rooms.filter((r) => r !== roomNumber(room))),
      // 이 탭이 지금 그 방 수신 중인지 (room:join 으로 참여 확인을 마친 방). 입력 중 표시처럼 DB 를 안 보는 이벤트용
      inRoom: (room) => (att.rooms ?? []).includes(roomNumber(room)),
    };
    registerChatHandlers(getIo(), socket);

    const handler = handlers.get(msg.e);
    const ack = msg.id != null ? (data) => send(ws, { t: 'ack', id: msg.id, d: data }) : undefined;
    if (!handler) return ack?.({ ok: false, message: '없는 이벤트예요.' });
    await handler(msg.d ?? {}, ack);
  }

  updateRooms(ws, change) {
    const att = ws.deserializeAttachment() ?? {};
    // 한 탭이 동시에 보고 있는 방은 많지 않지만, 2KB 제한을 넘지 않게 최근 100개까지만
    ws.serializeAttachment({ ...att, rooms: change(att.rooms ?? []).slice(-100) });
  }

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // 이미 닫힘
    }
  }

  async webSocketError(ws, err) {
    console.error('[realtime] 소켓 오류', err);
  }

  // ── Worker(API) 에서 RPC 로 부르는 것 ──

  // targets: 'all' 또는 ['user:3', 'room:5', …]
  broadcast(targets, event, data) {
    if (event === 'user:updated' && data?.id) this.userCache.delete(data.id); // 프로필이 바뀐 사람은 다음 이벤트 때 새로 읽기
    const frame = JSON.stringify({ t: 'event', e: event, d: data });
    const all = targets === 'all';
    const users = new Set();
    const rooms = new Set();
    if (!all) {
      for (const t of targets) {
        const [kind, n] = String(t).split(':');
        if (kind === 'user') users.add(Number(n));
        else if (kind === 'room') rooms.add(Number(n));
      }
    }
    // 중복 로그인 (0015): 새로 로그인하면 그 사람에게 account:session-replaced { sid } 가 온다.
    // 예전 세션(tokenSid 가 다른) 소켓은 이벤트를 보낸 뒤 끊는다 → 화면이 무시하더라도 더는 실시간 메시지를 못 받게.
    // 방금 로그인한 세션의 소켓(tokenSid 같음)은 그대로
    const replacedSid = event === 'account:session-replaced' ? data?.sid : null;
    // 로그아웃 · 강제 로그아웃 (2026-12-17): account:session-ended { sid, reason } → 바로 그 세션(tokenSid 가 같은)의 소켓에만 보내고 끊는다.
    // 그사이 새로 로그인한 소켓은 sid 가 달라서 그대로
    const ended = event === 'account:session-ended';
    let sent = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (!att?.userId) continue; // 로그인 확인 전 소켓에는 보내지 않음
      if (ended) {
        if (users.has(att.userId) && (att.tokenSid ?? null) === (data?.sid ?? null)) {
          send(ws, { t: 'event', e: event, d: data });
          this.fail(ws, 'unauthorized');
          sent += 1;
        }
        continue;
      }
      if (replacedSid) {
        if (users.has(att.userId) && att.tokenSid !== replacedSid) {
          send(ws, { t: 'event', e: event, d: data });
          this.fail(ws, 'session_replaced');
          sent += 1;
        }
        continue;
      }
      if (all || users.has(att.userId) || att.rooms?.some((r) => rooms.has(r))) {
        try {
          ws.send(frame);
          sent += 1;
        } catch {
          // 닫히는 중인 소켓
        }
      }
    }
    return sent;
  }

  // 그 사람의 모든 탭을 방 수신에서 뺀다
  leaveRoom(userId, roomId) {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att?.userId === userId && att.rooms?.includes(roomId)) {
        ws.serializeAttachment({ ...att, rooms: att.rooms.filter((r) => r !== roomId) });
      }
    }
  }

  // 그 사람의 화면이 지금 붙어 있는 로그인(세션 값)들 — 설정 › 보안 › 로그인된 기기의 "지금 접속 중"
  liveSessionIds(userId) {
    const sids = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()).filter((a) => a?.userId === userId && a.tokenSid).map((a) => a.tokenSid);
    return [...new Set(sids)];
  }

  onlineUserIds() {
    return [...new Set(this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()?.userId).filter(Boolean))];
  }

  // 관리자 페이지의 '접속 중' (2026-12-17): 최근에 살아 있다는 신호('ping')가 온 사람만.
  // 노트북을 덮거나 네트워크가 갑자기 끊기면 닫혔다는 신호가 안 와서 소켓이 한동안 남아 있음 → onlineUserIds 만 보면 계속 접속 중으로 보임
  activeUserIds() {
    const now = Date.now();
    const alive = (ws, att) => now - (this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? att.at ?? 0) < ALIVE_MS;
    const ids = this.ctx.getWebSockets().map((ws) => {
      const att = ws.deserializeAttachment();
      return att?.userId && alive(ws, att) ? att.userId : null;
    });
    return [...new Set(ids.filter(Boolean))];
  }

  // 예약 실행 (index.js scheduled → 회사마다)
  async runScheduled(company) {
    await this.ensureCompany(company);
    return this.run(() => runScheduledTasks(company.slug));
  }

  // 새 회사의 첫 사람: 가입 API 를 그대로 부르고 역할을 최종 관리자로, 부서는 경영지원팀(있으면)
  // 이미 사람이 있는 회사면 거절 (회사 만들기 요청을 다시 보내 남의 회사 관리자가 되는 것 방지)
  async bootstrapOwner(request) {
    const sql = this.ctx.storage.sql;
    if (sql.exec("SELECT COUNT(*) AS n FROM users WHERE role <> 'bot'").one().n > 0) {
      return Response.json({ message: '이미 사람이 있는 회사예요.' }, { status: 409 });
    }
    const res = await app.fetch(new Request(request.url, { method: 'POST', headers: request.headers, body: await request.text() }), this.companyEnv(), this.execCtx());
    if (res.status !== 201) return res;
    const data = await res.json();
    sql.exec(
      "UPDATE users SET role = 'owner', department = COALESCE((SELECT name FROM departments WHERE name = '경영지원팀'), department) WHERE id = ?",
      data.user.id,
    );
    // 입구가 코드로 확인한 회사 메일 → "인증됨" (0022: 인증한 주소가 지금 work_email 과 같을 때만 인증으로 봄)
    const verified = verifiedEmailOf(request);
    if (verified) {
      sql.exec(
        "UPDATE users SET work_email_verified = ?, work_email_verified_at = datetime('now', '+9 hours') WHERE id = ? AND lower(work_email) = ?",
        verified,
        data.user.id,
        verified,
      );
    }
    this.userCache.delete(data.user.id);
    return Response.json({ ...data, user: { ...data.user, role: 'owner' } }, { status: 201 });
  }

  // 새 회사 만들기가 중간에 끊겼을 때 (index.js): 사람이 만들어졌는지
  async hasPeople(company) {
    await this.ensureCompany(company);
    return this.ctx.storage.sql.exec("SELECT COUNT(*) AS n FROM users WHERE role <> 'bot'").one().n > 0;
  }

  // 회사 코드 찾기 (index.js): 이 회사에 이 메일의 최종 관리자가 있는지
  async ownerHasEmail(company, email) {
    await this.ensureCompany(company);
    return this.ctx.storage.sql.exec("SELECT 1 FROM users WHERE role = 'owner' AND lower(work_email) = ? LIMIT 1", String(email).toLowerCase()).toArray().length > 0;
  }

  // 지금 접속 수 (상태 화면·시험용)
  stats() {
    const sockets = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment());
    return { sockets: sockets.length, users: new Set(sockets.map((a) => a?.userId).filter(Boolean)).size };
  }
}

const roomNumber = (room) => Number(String(room).replace('room:', ''));

function send(ws, obj) {
  try {
    ws.send(JSON.stringify(obj));
  } catch {
    // 닫히는 중
  }
}
