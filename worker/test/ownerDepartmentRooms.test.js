// 최종 관리자 부서방 (2026-12-18): 모든 부서방이 보이고, 열면 참여, 다른 부서방은 나갈 수 있음
// 실제 migrations 를 메모리 SQLite 에 넣고 확인 (실시간은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { CAN_SEE_ROOM, leaveBlockedReason } from '../src/modules/rooms/rooms.access.js';
import { syncDepartmentRoom } from '../src/modules/rooms/department.service.js';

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
const deptRooms = () => db.prepare("SELECT department FROM rooms WHERE type = 'department' ORDER BY department").all().map((r) => r.department);
const roomOf = (dept) => db.prepare("SELECT id, type, department FROM rooms WHERE type = 'department' AND department = ?").get(dept);
const membersOf = (dept) => db.prepare('SELECT user_id AS id FROM room_members WHERE room_id = ? ORDER BY user_id').all(roomOf(dept).id).map((r) => r.id);
const canSee = (userId, dept) => db.prepare(`SELECT COUNT(*) AS n FROM rooms r, users u WHERE r.type = 'department' AND r.department = ? AND u.id = ? AND ${CAN_SEE_ROOM}`).get(dept, userId).n === 1;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM room_members; DELETE FROM rooms; DELETE FROM departments');
  db.exec("INSERT INTO departments (name) VALUES ('개발팀'), ('영업팀'), ('인사팀')");
  const add = db.prepare('INSERT OR IGNORE INTO users (id, username, password_hash, nickname, department, role) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(201, 'boss', 'x', '사장', '개발팀', 'owner');
  add.run(202, 'adm', 'x', '운영', '개발팀', 'admin');
  add.run(203, 'sales', 'x', '영업', '영업팀', 'user');
  add.run(204, 'dev', 'x', '개발', '개발팀', 'user');
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare }, REALTIME: { idFromName: () => 1, get: () => new Proxy({}, { get: () => async () => {} }) } });
});

test('최종 관리자가 방 목록을 받으면 모든 부서방이 생기고, 그 부서 사람만 자동 참여 (최종 관리자는 내 부서만)', async () => {
  await syncDepartmentRoom(user(201));
  assert.deepEqual(deptRooms(), ['개발팀', '영업팀', '인사팀']);
  assert.deepEqual(membersOf('개발팀'), [201, 202, 204]);
  assert.deepEqual(membersOf('영업팀'), [203]);
  assert.deepEqual(membersOf('인사팀'), []);
  await syncDepartmentRoom(user(201)); // 두 번 해도 그대로
  assert.deepEqual(deptRooms(), ['개발팀', '영업팀', '인사팀']);
});

test('보이는 조건: 최종 관리자는 모든 부서방, 관리자 · 일반은 내 부서방만', async () => {
  await syncDepartmentRoom(user(201));
  assert.deepEqual(['개발팀', '영업팀', '인사팀'].map((d) => canSee(201, d)), [true, true, true]);
  assert.deepEqual(['개발팀', '영업팀', '인사팀'].map((d) => canSee(202, d)), [true, false, false]);
  assert.deepEqual(['개발팀', '영업팀', '인사팀'].map((d) => canSee(203, d)), [false, true, false]);
});

test('최종 관리자가 들어간 다른 부서방은 다음 동기화에도 남고, 나갈 수 있음 (내 부서방은 못 나감)', async () => {
  await syncDepartmentRoom(user(201));
  db.prepare('INSERT INTO room_members (room_id, user_id) VALUES (?, 201)').run(roomOf('영업팀').id); // 열어서 참여
  await syncDepartmentRoom(user(201));
  assert.deepEqual(membersOf('영업팀'), [201, 203]);
  assert.equal(leaveBlockedReason(roomOf('영업팀'), user(201)), null);
  assert.match(leaveBlockedReason(roomOf('개발팀'), user(201)), /나갈 수 없어요/);
  assert.match(leaveBlockedReason(roomOf('영업팀'), user(203)), /나갈 수 없어요/);
});

test('일반 사용자는 부서를 옮기면 예전 부서방에서 빠짐 (기존 동작 그대로)', async () => {
  await syncDepartmentRoom(user(204));
  assert.deepEqual(membersOf('개발팀'), [201, 202, 204]);
  db.prepare("UPDATE users SET department = '영업팀' WHERE id = 204").run();
  await syncDepartmentRoom(user(204));
  assert.deepEqual(membersOf('개발팀'), [201, 202]);
  assert.ok(membersOf('영업팀').includes(204));
  assert.deepEqual(deptRooms(), ['개발팀', '영업팀']); // 일반 사용자는 다른 부서방을 만들지 않음
});

test('지운 부서의 방(부서 NULL)은 최종 관리자에게도 안 보임', async () => {
  await syncDepartmentRoom(user(201));
  db.exec('PRAGMA foreign_keys = ON');
  db.prepare("DELETE FROM departments WHERE name = '인사팀'").run();
  const n = db.prepare(`SELECT COUNT(*) AS n FROM rooms r, users u WHERE r.type = 'department' AND r.department IS NULL AND u.id = 201 AND ${CAN_SEE_ROOM}`).get().n;
  assert.equal(n, 0);
});
