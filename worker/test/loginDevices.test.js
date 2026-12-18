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

test('두 곳에서 로그인해도 둘 다 유효 (예전처럼 앞의 것을 끊지 않음)', async () => {
  const a = await startSession(7, { userAgent: 'Mozilla/5.0 (Macintosh) Chrome/120' });
  const b = await startSession(7, { userAgent: 'Mozilla/5.0 (iPhone) Safari/17', remember: true });
  assert.equal(await valid(a), true);
  assert.equal(await valid(b), true);
  assert.ok(b.startsWith('k'));
});

test('한 곳만 끝내면 그 로그인만 무효, 이유는 revoked · 화면 알림은 그 세션에만', async () => {
  const a = await startSession(7);
  const b = await startSession(7);
  assert.equal(await endSession(7, a, 'revoked'), true);
  assert.equal(await valid(a), false);
  assert.equal(await valid(b), true);
  assert.equal(await sessionOverReason(a), 'revoked');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(emitted.at(-1).slice(1), ['account:session-ended', { sid: a, reason: 'revoked' }]);
  assert.equal(await endSession(7, a, 'revoked'), false); // 이미 끝남
});

test('목록: 지금 로그인 표시 · 끝난 것 · 기간 지난 것은 빠짐, 남의 줄 번호로는 못 끝냄', async () => {
  const a = await startSession(7, { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  const b = await startSession(7);
  const old = await startSession(7);
  db.prepare("UPDATE login_logs SET created_at = datetime('now', '+9 hours', '-8 days') WHERE session_id = ?").run(old); // 7일 지난 보통 로그인
  const list = await listOpenSessions(7, { currentSid: a, liveSids: new Set([b]) });
  assert.equal(list.length, 2);
  assert.equal(list[0].current, true);
  assert.equal(list.find((s) => !s.current).online, true);
  assert.ok(list.every((s) => !('sid' in s)));
  assert.equal(await openSessionSid(7, list[1].id), b);
  assert.equal(await openSessionSid(8, list[1].id), null);
});

test('다른 곳 모두 로그아웃: 지금 것만 남김 / 관리자 강제는 전부', async () => {
  const a = await startSession(7);
  const b = await startSession(7);
  const c = await startSession(7);
  assert.equal(await endAllSessions(7, 'revoked', { except: b }), 2);
  assert.deepEqual([await valid(a), await valid(b), await valid(c)], [false, true, false]);
  assert.equal(await endAllSessions(7, 'forced'), 1);
  assert.equal(await valid(b), false);
  assert.equal(await sessionOverReason(b), 'forced');
});

test('0020 전 로그인(기록 없음)은 예전 규칙 · 관리자 강제 로그아웃으로 끊김', async () => {
  db.prepare("UPDATE users SET session_id = 'legacy1' WHERE id = 7").run();
  assert.equal(await valid('legacy1'), true);
  assert.equal(await valid('other'), false);
  assert.equal(await endAllSessions(7, 'forced'), 1);
  assert.equal(await valid('legacy1'), false);
});

test('기기 관리: 로그인 기록에 기억된 브라우저 번호가 남고 목록에 trustId 로 나옴', async () => {
  const a = await startSession(7, { trustedId: 3 });
  const b = await startSession(7);
  const list = await listOpenSessions(7, { currentSid: a });
  assert.equal(list.find((s) => s.current).trustId, 3);
  assert.equal(list.find((s) => !s.current).trustId, null);
  const { linkSessionTrust } = await import('../src/modules/auth/session.service.js');
  await linkSessionTrust(7, b, 4); // 기억표를 가진 화면이 "아직 써요"를 보낼 때 묶임
  await linkSessionTrust(7, a, 9); // 이미 묶인 것은 그대로
  const again = await listOpenSessions(7, { currentSid: a });
  assert.deepEqual(again.map((s) => s.trustId).sort(), [3, 4]);
});
