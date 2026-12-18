// 중복 로그인 허용 + 로그인된 기기 (0028, 2026-12-18): 실제 migrations 를 메모리 SQLite 에 넣고 확인 (실시간은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { findAuthUser, sessionValid } from '../src/modules/auth/auth.service.js';
import { startSession, endSession, endAllSessions, listOpenSessions, openSessionSid, sessionOverReason } from '../src/modules/auth/session.service.js';

const dir = new URL('../migrations/', import.meta.url);
let db;
let emitted;

function prepare(sql, args = []) {
  const all = () => {
    const st = db.prepare(sql);
    if (st.columns().length) return { results: st.all(...args).map((r) => ({ ...r })), meta: {} };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  return { bind: (...a) => prepare(sql, a), all: async () => all(), now: all };
}
const batch = async (stmts) => stmts.map((s) => s.now());

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, role) VALUES (7, 'kim', 'x', '김', 'user')").run();
  emitted = [];
  const realtime = new Proxy({}, { get: (_, name) => async (...a) => (name === 'broadcast' ? emitted.push(a) : undefined) });
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare, batch }, REALTIME: { idFromName: () => 1, get: () => realtime } });
});

const valid = async (sid) => sessionValid(await findAuthUser(7, sid), sid);
const PC = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' };
const PC2 = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0' };
const PHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' };
const TABLET = { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' };
const tick = () => new Promise((r) => setTimeout(r, 0));

test('PC 1대 · 모바일 1대는 같이 유효 — 같은 종류로 새로 로그인하면 예전 것은 끝(replaced)', async () => {
  const pc = await startSession(7, PC);
  const phone = await startSession(7, { ...PHONE, remember: true });
  assert.deepEqual([await valid(pc), await valid(phone)], [true, true]);
  assert.ok(phone.startsWith('k'));
  const pc2 = await startSession(7, PC2); // 다른 PC → 예전 PC 끊김, 모바일은 그대로
  assert.deepEqual([await valid(pc), await valid(pc2), await valid(phone)], [false, true, true]);
  assert.equal(await sessionOverReason(pc), 'replaced');
  await tick();
  assert.ok(emitted.some((e) => e[1] === 'account:session-ended' && e[2].sid === pc && e[2].reason === 'replaced'));
  const tab = await startSession(7, TABLET); // 태블릿은 모바일 → 휴대폰 끊김
  assert.deepEqual([await valid(phone), await valid(tab), await valid(pc2)], [false, true, true]);
});

test('원격 로그아웃: 그 로그인만 무효, 이유는 revoked · 알림은 그 세션에만', async () => {
  const pc = await startSession(7, PC);
  const phone = await startSession(7, PHONE);
  assert.equal(await endSession(7, phone, 'revoked'), true);
  assert.deepEqual([await valid(phone), await valid(pc)], [false, true]);
  assert.equal(await sessionOverReason(phone), 'revoked');
  await tick();
  assert.deepEqual(emitted.at(-1).slice(1), ['account:session-ended', { sid: phone, reason: 'revoked' }]);
  assert.equal(await endSession(7, phone, 'revoked'), false); // 이미 끝남
});

test('목록: 종류 · 지금 로그인 표시 · 기간 지난 것은 빠짐, 남의 줄 번호로는 못 끝냄', async () => {
  const pc = await startSession(7, PC);
  const phone = await startSession(7, PHONE);
  let list = await listOpenSessions(7, { currentSid: pc, liveSids: new Set([phone]) });
  assert.deepEqual(list.map((s) => [s.kind, s.current, s.online]), [['pc', true, false], ['mobile', false, true]]);
  assert.ok(list.every((s) => !('sid' in s)));
  assert.equal(await openSessionSid(7, list[1].id), phone);
  assert.equal(await openSessionSid(8, list[1].id), null);
  db.prepare("UPDATE login_logs SET created_at = datetime('now', '+9 hours', '-8 days') WHERE session_id = ?").run(phone); // 7일 지난 보통 로그인
  list = await listOpenSessions(7, { currentSid: pc });
  assert.equal(list.length, 1);
});

test('다른 곳 모두 로그아웃: 지금 것만 남김 / 관리자 강제는 전부', async () => {
  const pc = await startSession(7, PC);
  const phone = await startSession(7, PHONE);
  assert.equal(await endAllSessions(7, 'revoked', { except: pc }), 1);
  assert.deepEqual([await valid(pc), await valid(phone)], [true, false]);
  assert.equal(await endAllSessions(7, 'forced'), 1);
  assert.equal(await valid(pc), false);
  assert.equal(await sessionOverReason(pc), 'forced');
});

test('0020 전 로그인(기록 없음)은 예전 규칙 · 관리자 강제 로그아웃으로 끊김', async () => {
  db.prepare("UPDATE users SET session_id = 'legacy1' WHERE id = 7").run();
  assert.equal(await valid('legacy1'), true);
  assert.equal(await valid('other'), false);
  assert.equal(await endAllSessions(7, 'forced'), 1);
  assert.equal(await valid('legacy1'), false);
});

test('기기 관리: 로그인 기록에 인증된 기기 번호가 남고 목록에 trustId 로 나옴', async () => {
  const a = await startSession(7, { ...PC, trustedId: 3 });
  const b = await startSession(7, PHONE);
  const list = await listOpenSessions(7, { currentSid: a });
  assert.equal(list.find((s) => s.current).trustId, 3);
  assert.equal(list.find((s) => !s.current).trustId, null);
  const { linkSessionTrust } = await import('../src/modules/auth/session.service.js');
  await linkSessionTrust(7, b, 4); // 기억표를 가진 화면이 "아직 써요"를 보낼 때 묶임
  await linkSessionTrust(7, a, 9); // 이미 묶인 것은 그대로
  const again = await listOpenSessions(7, { currentSid: a });
  assert.deepEqual(again.map((s) => s.trustId).sort(), [3, 4]);
});
