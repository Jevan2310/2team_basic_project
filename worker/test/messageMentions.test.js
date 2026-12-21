// 메시지 멘션 (2026-12-21 홈 개편 2차): @로 부른 사람 저장 · 나를 언급한 메시지 목록 · 읽음은 방 책갈피로
// 실제 migrations 를 메모리 SQLite 에 넣고 확인 (실시간은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { saveMemberMessage, cleanMentions, listMyMentions } from '../src/modules/messages/messages.service.js';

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
async function batch(stmts) {
  db.exec('BEGIN');
  try {
    const out = stmts.map((s) => s.now());
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const mentionRows = () => db.prepare('SELECT message_id AS m, user_id AS u FROM message_mentions ORDER BY m, u').all().map((r) => `${r.m}:${r.u}`);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec('DELETE FROM room_members; DELETE FROM rooms');
  const add = db.prepare('INSERT OR IGNORE INTO users (id, username, password_hash, nickname, department, role) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(401, 'ma', 'x', '가', '개발팀', 'user');
  add.run(402, 'mb', 'x', '나', '개발팀', 'user');
  add.run(403, 'mc', 'x', '다', '영업팀', 'user'); // 방에 없는 사람
  add.run(404, 'mbot', 'x', '봇', null, 'bot');
  db.exec("INSERT INTO rooms (id, name, type, created_by) VALUES (911, '프로젝트', 'group', 401)");
  db.exec('INSERT INTO room_members (room_id, user_id) VALUES (911, 401), (911, 402), (911, 404)');
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare, batch }, REALTIME: { idFromName: () => 1, get: () => new Proxy({}, { get: () => async () => {} }) } });
});

test('cleanMentions: 숫자만, 겹치면 하나, 나 빼고, 20명까지', () => {
  assert.deepEqual(cleanMentions([402, '402', 401, -1, 'x', 1.5, 403], 401), [402, 403]);
  assert.deepEqual(cleanMentions('402', 401), []);
  assert.equal(cleanMentions(Array.from({ length: 30 }, (_, i) => i + 1), 999).length, 20);
});

test('참여자만 저장 (방에 없는 사람 · 봇은 빠짐), metadata 에는 보낸 목록', async () => {
  const msg = await saveMemberMessage({ roomId: 911, userId: 401, content: '@나 @다 확인해 주세요', mentions: [402, 403, 404] });
  assert.deepEqual(msg.metadata, { mentions: [402, 403, 404] });
  assert.deepEqual(mentionRows(), [`${msg.id}:402`]);
});

test('멘션이 없으면 metadata 없음 · 참여자가 아닌 사람이 보내면 아무것도 안 생김', async () => {
  const plain = await saveMemberMessage({ roomId: 911, userId: 401, content: '안녕하세요' });
  assert.equal(plain.metadata, null);
  const no = await saveMemberMessage({ roomId: 911, userId: 403, content: '@나', mentions: [402] });
  assert.equal(no, null);
  assert.deepEqual(mentionRows(), []); // 앞 글(plain)에 잘못 붙지 않음
});

test('나를 언급한 메시지: 최근 순, 방을 읽으면 읽음, 지운 글 · 나간 방은 빠짐', async () => {
  const a = await saveMemberMessage({ roomId: 911, userId: 401, content: '@나 첫 번째', mentions: [402] });
  const b = await saveMemberMessage({ roomId: 911, userId: 401, content: '@나 두 번째', mentions: [402] });
  let r = await listMyMentions(402);
  assert.deepEqual(r.mentions.map((m) => [m.id, m.read, m.user.nickname, m.roomName]), [[b.id, false, '가', '프로젝트'], [a.id, false, '가', '프로젝트']]);
  assert.equal(r.unread, 2);

  db.prepare('UPDATE room_members SET last_read_message_id = ? WHERE room_id = 911 AND user_id = 402').run(a.id);
  r = await listMyMentions(402);
  assert.deepEqual(r.mentions.map((m) => m.read), [false, true]);
  assert.equal(r.unread, 1);

  db.prepare("UPDATE messages SET deleted_at = datetime('now') WHERE id = ?").run(b.id);
  r = await listMyMentions(402);
  assert.deepEqual([r.mentions.map((m) => m.id), r.unread], [[a.id], 0]);

  db.exec('DELETE FROM room_members WHERE room_id = 911 AND user_id = 402');
  assert.deepEqual(await listMyMentions(402), { mentions: [], unread: 0 });
  assert.deepEqual((await listMyMentions(401)).mentions, []); // 보낸 사람 목록에는 없음
});
