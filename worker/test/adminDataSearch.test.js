// 관리자 데이터 상세 — 모든 표에서 데이터 찾기 (2026-12-21, searchAll)
// 실제 migrations 를 메모리 SQLite 에 넣고 확인: 찾은 줄 수 · 가린 칸(대화 내용 · 비밀번호 해시)은 안 찾음 · 2글자부터
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { searchAll } from '../src/modules/admin/admin.data.js';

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

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const add = db.prepare('INSERT INTO users (id, username, password_hash, nickname, department, role) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(301, 'leave1', 'zzhashzz', '연차왕', '개발팀', 'user');
  const room = db.prepare("INSERT INTO rooms (name, type, created_by) VALUES ('연차 공유방', 'group', 301)").run();
  db.prepare("INSERT INTO messages (room_id, user_id, type, content) VALUES (?, 301, 'text', '연차 비밀 대화')").run(room.lastInsertRowid);
  db.prepare("INSERT INTO messages (room_id, user_id, type, content) VALUES (?, 301, 'text', '오직본문에만있는말')").run(room.lastInsertRowid);
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare } });
});

test('찾는 말이 들어간 표와 줄 수 (묶음 · 이름 포함)', async () => {
  const { q, results } = await searchAll('  연차 ');
  assert.equal(q, '연차');
  const users = results.find((r) => r.name === 'users');
  const rooms = results.find((r) => r.name === 'rooms');
  assert.deepEqual(users, { name: 'users', label: '사람', area: '계정', count: 1 });
  assert.deepEqual(rooms, { name: 'rooms', label: '채팅방', area: '채팅', count: 1 });
});

test('메시지 본문(대화 내용)은 찾지 않음 — 줄 수로도 새지 않게', async () => {
  const { results } = await searchAll('오직본문에만있는말');
  assert.deepEqual(results, []);
  assert.equal((await searchAll('연차')).results.some((r) => r.name === 'messages'), false);
});

test('비밀번호 해시 같은 비밀 칸도 찾지 않음', async () => {
  assert.deepEqual((await searchAll('zzhashzz')).results, []);
});

test('2글자 미만이면 찾지 않음', async () => {
  assert.deepEqual((await searchAll('연')).results, []);
  assert.deepEqual((await searchAll('')).results, []);
});
