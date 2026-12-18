// 신규 입사자 안내 방: 실제 migrations 를 메모리 SQLite 에 넣고 자동 참여 · 빠지기 · 보이는 조건을 확인 (실시간은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { CAN_SEE_ROOM, leaveBlockedReason } from '../src/modules/rooms/rooms.access.js';
import { syncOnboardingRoom, belongsToOnboarding } from '../src/modules/rooms/onboarding.service.js';

const dir = new URL('../migrations/', import.meta.url);
let db;

function prepare(sql, args = []) {
  const all = () => {
    const st = db.prepare(sql);
    if (st.columns().length) return { results: st.all(...args).map((r) => ({ ...r })), meta: {} };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  return { bind: (...a) => prepare(sql, a), all: async () => all(), now: all };
}

const user = (id) => db.prepare('SELECT id, username, nickname, department, role FROM users WHERE id = ?').get(id);
const members = () => db.prepare("SELECT m.user_id AS id FROM room_members m JOIN rooms r ON r.id = m.room_id AND r.type = 'onboarding' ORDER BY m.user_id").all().map((r) => r.id);
const canSee = (userId) => db.prepare(`SELECT COUNT(*) AS n FROM rooms r, users u WHERE r.type = 'onboarding' AND u.id = ? AND ${CAN_SEE_ROOM}`).get(userId).n === 1;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec("INSERT OR IGNORE INTO departments (name) VALUES ('인사팀'), ('개발팀')");
  const add = db.prepare('INSERT OR IGNORE INTO users (id, username, password_hash, nickname, department, role) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(101, 'new1', 'x', '신입', null, 'user');
  add.run(102, 'hr1', 'x', '인사', '인사팀', 'user');
  add.run(103, 'dev1', 'x', '개발', '개발팀', 'user');
  add.run(104, 'boss', 'x', '관리자', '개발팀', 'admin');
  add.run(905, 'bot905', '!', '봇', null, 'bot');
  // 실시간 메서드는 모두 아무 일 안 함
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare }, REALTIME: { idFromName: () => 1, get: () => new Proxy({}, { get: () => async () => {} }) } });
});

test('누가 들어가나: 부서 없는 사람 · 인사팀 · 관리자 (봇 · 다른 부서 일반은 아님)', () => {
  assert.deepEqual([101, 102, 103, 104, 905].map((id) => belongsToOnboarding(user(id))), [true, true, false, true, false]);
});

test('방 목록을 받을 때 자동으로 들어가고, 방은 하나만 생김', async () => {
  for (const id of [101, 102, 103, 104, 905]) await syncOnboardingRoom(user(id));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE type = 'onboarding'").get().n, 1);
  assert.equal(db.prepare("SELECT name FROM rooms WHERE type = 'onboarding'").get().name, '신규 입사자 안내');
  assert.deepEqual(members(), [101, 102, 104]);
  await syncOnboardingRoom(user(101)); // 두 번 해도 그대로
  assert.deepEqual(members(), [101, 102, 104]);
});

test('부서가 정해지면 다음 접속 때 빠지고, 다시 볼 수 없음', async () => {
  await syncOnboardingRoom(user(101));
  assert.equal(canSee(101), true);
  db.prepare("UPDATE users SET department = '개발팀' WHERE id = 101").run();
  assert.equal(canSee(101), false); // 참여 기록이 남아 있어도 바로 못 봄
  await syncOnboardingRoom(user(101));
  assert.deepEqual(members(), []);
});

test('보이는 조건: 신입 · 인사팀 · 관리자만, 나가기는 막힘', async () => {
  await syncOnboardingRoom(user(101));
  assert.deepEqual([101, 102, 103, 104, 905].map(canSee), [true, true, false, true, false]);
  assert.match(leaveBlockedReason({ type: 'onboarding' }), /나갈 수 없어요/);
});
