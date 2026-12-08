import { pool, batch, NOW, parseRow } from '../../lib/db.js';
import { CAN_SEE_ROOM } from '../rooms/rooms.access.js';

export const MESSAGE_MAX_LENGTH = 2000;

// 누를 수 있는 반응. 화면(client/src/components/messages/reactions.js)과 같은 목록이어야 한다.
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// 메시지 + 보낸 사람 정보를 화면에 쓰기 좋은 모양으로
const SELECT_MESSAGE = `
  SELECT m.id, m.room_id AS roomId, m.type, m.content, m.metadata, m.created_at AS createdAt,
         m.edited_at AS editedAt, m.deleted_at AS deletedAt,
         u.id AS userId, u.nickname, u.department, u.role, u.avatar_url AS avatarUrl
    FROM messages m
    LEFT JOIN users u ON u.id = m.user_id`;

function toMessage(row, reactions = []) {
  const deleted = Boolean(row.deletedAt);
  return {
    id: row.id,
    roomId: row.roomId,
    type: row.type,
    content: deleted ? '' : row.content, // 지운 메시지는 내용을 보내지 않는다
    metadata: deleted ? null : row.metadata,
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    deletedAt: row.deletedAt,
    reactions: deleted ? [] : reactions, // [{ emoji: '👍', userIds: [1, 3] }] — 먼저 누른 순서
    user: row.userId
      ? { id: row.userId, nickname: row.nickname, department: row.department, role: row.role, avatarUrl: row.avatarUrl }
      : null,
  };
}

// 메시지 여러 개의 반응을 한 번에 모은다 → Map(메시지 id → 반응 목록)
async function reactionsOf(messageIds) {
  const byMessage = new Map();
  if (!messageIds.length) return byMessage;
  const [rows] = await pool.query(
    `SELECT message_id AS messageId, emoji, user_id AS userId
       FROM message_reactions
      WHERE message_id IN (?)
      ORDER BY created_at, user_id`,
    [messageIds],
  );
  for (const r of rows) {
    const list = byMessage.get(r.messageId) ?? [];
    let item = list.find((x) => x.emoji === r.emoji);
    if (!item) {
      item = { emoji: r.emoji, userIds: [] };
      list.push(item);
    }
    item.userIds.push(r.userId);
    byMessage.set(r.messageId, list);
  }
  return byMessage;
}

async function withReactions(rows) {
  const byMessage = await reactionsOf(rows.map((r) => r.id));
  return rows.map((r) => toMessage(r, byMessage.get(r.id)));
}

export async function findMessage(id) {
  const [rows] = await pool.query(`${SELECT_MESSAGE} WHERE m.id = ?`, [id]);
  return rows[0] ? (await withReactions(rows))[0] : null;
}

// 메시지 저장 (type: text 일반 / system 입장·퇴장 안내 / 확장: bot, vacation …)
export async function saveMessage({ roomId, userId = null, type = 'text', content, metadata = null }) {
  const [result] = await pool.query(
    'INSERT INTO messages (room_id, user_id, type, content, metadata) VALUES (?, ?, ?, ?, ?)',
    [roomId, userId, type, content, metadata ? JSON.stringify(metadata) : null],
  );
  return findMessage(result.insertId);
}

// 채팅 입력칸에서 보낸 글 저장 (message:send 전용, 가장 자주 불리는 길이라 빠르게).
// 예전: 참여 확인(isMember) → INSERT → 다시 읽기 → 반응 읽기 = DB 왕복 4번.
// 배포 환경에서는 DB 한 번 다녀오는 데 수십~수백 ms 라 글이 화면에 뜨기까지 1초 가까이 걸렸다.
// 지금: D1 batch 하나(= 왕복 1번, 한 트랜잭션)로
//   ① 참여자일 때만 INSERT (INSERT … SELECT … WHERE EXISTS — isMember 와 같은 조건)
//   ② 방금 넣은 글을 보낸 사람 정보와 함께 읽기. changes() = 1 (①이 실제로 넣었을 때)만 → 참여자가 아니면 빈 결과
// 새 글이라 반응은 아직 없으므로 반응 조회는 하지 않는다.
// 돌려주는 값: 메시지, 참여자가 아니면 null
export async function saveMemberMessage({ roomId, userId, content }) {
  const [, read] = await batch([
    [
      `INSERT INTO messages (room_id, user_id, type, content)
       SELECT ?, ?, 'text', ?
        WHERE EXISTS (
          SELECT 1
            FROM room_members m
            JOIN rooms r ON r.id = m.room_id
            JOIN users u ON u.id = m.user_id
           WHERE m.room_id = ? AND m.user_id = ? AND ${CAN_SEE_ROOM}
        )`,
      [roomId, userId, content, roomId, userId],
    ],
    [`${SELECT_MESSAGE} WHERE m.id = last_insert_rowid() AND changes() = 1`],
  ]);
  const row = read.results[0];
  return row ? toMessage(parseRow(row)) : null;
}

// 최근 메시지 limit개 (before 가 있으면 그 번호보다 이전 것). 화면에 그리기 좋게 오래된 것 → 최근 순으로 돌려준다.
export async function listMessages(roomId, { before = null, limit = 50 } = {}) {
  const params = [roomId];
  let where = 'WHERE m.room_id = ?';
  if (before) {
    where += ' AND m.id < ?';
    params.push(before);
  }
  params.push(limit + 1); // 하나 더 가져와서 "더 있는지" 판단
  const [rows] = await pool.query(`${SELECT_MESSAGE} ${where} ORDER BY m.id DESC LIMIT ?`, params);
  const hasMore = rows.length > limit;
  return { messages: await withReactions(rows.slice(0, limit).reverse()), hasMore };
}

// after 보다 뒤에 온 메시지 limit개 (오래된 것 → 최근 순). 다시 연결됐을 때 놓친 것을 빈틈없이 받아 오는 용도
export async function listMessagesAfter(roomId, { after, limit = 100 }) {
  const [rows] = await pool.query(`${SELECT_MESSAGE} WHERE m.room_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT ?`, [
    roomId,
    after,
    limit + 1,
  ]);
  const hasMore = rows.length > limit;
  return { messages: await withReactions(rows.slice(0, limit)), hasMore };
}

// 수정: 내용 바꾸고 수정 시각 기록
export async function editMessage(id, content) {
  await pool.query(`UPDATE messages SET content = ?, edited_at = ${NOW} WHERE id = ? AND deleted_at IS NULL`, [content, id]);
  return findMessage(id);
}

// 삭제: 행은 남기고(읽음 책갈피·메시지 순서가 그대로 유지) 내용·반응만 지운다
export async function deleteMessage(id) {
  await batch([
    ['DELETE FROM message_reactions WHERE message_id = ?', [id]],
    ["UPDATE messages SET content = '', metadata = NULL, deleted_at = datetime('now', '+9 hours') WHERE id = ?", [id]],
  ]);
  return findMessage(id);
}

// 반응 누르기/취소: 이미 눌렀으면 지우고, 아니면 추가
export async function toggleReaction(messageId, userId, emoji) {
  const [removed] = await pool.query(
    'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
    [messageId, userId, emoji],
  );
  if (removed.affectedRows === 0) {
    await pool.query(
      `INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji)
       SELECT id, ?, ? FROM messages WHERE id = ? AND deleted_at IS NULL`,
      [userId, emoji, messageId],
    );
  }
  return findMessage(messageId);
}
