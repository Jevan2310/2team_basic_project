// 채팅방 즐겨찾기 (2026-12-21 홈 개편): 사람마다 따로 저장, 방 목록에 favorite 표시, 나간 방은 목록에서 빠짐
// 실제 migrations 를 메모리 SQLite 에 넣고 확인 (실시간은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { listRooms, setFavorite } from '../src/modules/rooms/rooms.service.js';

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

const favOf = async (userId) => (await listRooms(userId)).filter((r) => r.favorite).map((r) => r.id);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM room_members; DELETE FROM rooms');
  const add = db.prepare('INSERT OR IGNORE INTO users (id, username, password_hash, nickname, department, role) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(301, 'fa', 'x', '가', '개발팀', 'user');
  add.run(302, 'fb', 'x', '나', '개발팀', 'user');
  db.exec("INSERT INTO rooms (id, name, type, created_by) VALUES (901, '프로젝트', 'group', 301), (902, '잡담', 'group', 301)");
  db.exec('INSERT INTO room_members (room_id, user_id) VALUES (901, 301), (902, 301), (901, 302)');
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare }, REALTIME: { idFromName: () => 1, get: () => new Proxy({}, { get: () => async () => {} }) } });
});

test('켜면 내 방 목록에만 favorite, 다른 사람 목록은 그대로', async () => {
  const r = await setFavorite(901, 301, true);
  assert.equal(r.favorite, true);
  assert.ok(r.favoritedAt);
  assert.deepEqual(await favOf(301), [901]);
  assert.deepEqual(await favOf(302), []);
});

test('두 번 켜도 하나, 끄면 빠짐 (없는 걸 꺼도 괜찮음)', async () => {
  await setFavorite(901, 301, true);
  await setFavorite(901, 301, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_favorites').get().n, 1);
  const off = await setFavorite(901, 301, false);
  assert.deepEqual(off, { favorite: false, favoritedAt: null });
  assert.deepEqual(await favOf(301), []);
  await setFavorite(902, 301, false);
});

test('방에서 나가면 목록에서 빠지고, 다시 들어오면 그대로 즐겨찾기', async () => {
  await setFavorite(902, 301, true);
  db.exec('DELETE FROM room_members WHERE room_id = 902 AND user_id = 301');
  assert.deepEqual(await favOf(301), []);
  db.exec('INSERT INTO room_members (room_id, user_id) VALUES (902, 301)');
  assert.deepEqual(await favOf(301), [902]);
});
