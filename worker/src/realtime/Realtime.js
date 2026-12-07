import { DurableObject } from 'cloudflare:workers';
import { runWith } from '../env.js';
import { verifyToken, findUserById } from '../modules/auth/auth.service.js';
import { randomHex } from '../lib/crypto.js';
import { registerChatHandlers } from './chat.handlers.js';
import { getIo } from './io.js';
import { usageToday } from '../modules/bot/budget.js';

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
export class Realtime extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // 같은 요청 안에서 getEnv()·getIo() 가 이 객체를 쓰게
  run(fn) {
    return runWith({ env: this.env, ctx: this.ctx, realtime: this }, fn);
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ sid: randomHex(8), userId: null, rooms: [], at: Date.now() });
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
    let userId;
    try {
      userId = await verifyToken(token);
    } catch {
      return this.fail(ws, 'unauthorized');
    }
    try {
      const user = await findUserById(userId);
      if (!user) return this.fail(ws, 'unauthorized');
      ws.serializeAttachment({ ...att, userId: user.id, rooms: [] });
      send(ws, { t: 'hello', sid: att.sid, message: `${user.nickname}님 소켓 연결 성공` });
    } catch (err) {
      console.error('[realtime] 로그인 확인 실패', err);
      this.fail(ws, 'server_busy');
    }
  }

  fail(ws, message) {
    send(ws, { t: 'connect_error', message });
    try {
      ws.close(message === 'unauthorized' ? 4001 : 1011, message);
    } catch {
      // 이미 닫힘
    }
  }

  // 화면이 보낸 이벤트 하나 처리. 핸들러 코드는 Socket.IO 때 모양 그대로 (socket.on / socket.join / ack)
  async dispatch(ws, att, msg) {
    const user = await findUserById(att.userId); // 이름·부서가 바뀌었을 수 있어 매번 새로 (지워진 계정이면 끊음)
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
    let sent = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (!att?.userId) continue; // 로그인 확인 전 소켓에는 보내지 않음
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

  onlineUserIds() {
    return [...new Set(this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()?.userId).filter(Boolean))];
  }

  // 봇 AI 오늘 사용량 (뉴런). 기록이 이 객체의 저장소에 있어서 API(GET /api/bot/status)가 RPC 로 물어봄
  aiUsage() {
    return this.run(() => usageToday());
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
