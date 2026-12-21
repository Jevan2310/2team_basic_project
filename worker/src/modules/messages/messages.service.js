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
// 멘션 (2026-12-21): mentions = 부른 사람 id 목록 (cleanMentions 로 거른 것).
//   metadata.mentions 에 그대로 남기고(화면 강조용), message_mentions 에는 지금 그 방 참여자 · 볼 수 있는 사람만 (봇 · 나 빼고)
//   ③ 도 같은 batch 라 왕복은 그대로 1번. changes() = 1 은 ①이 실제로 넣었을 때 (②는 SELECT 라 그대로)
//   ③ 에서 글 번호를 last_insert_rowid() 로 읽으면 안 된다: 첫 사람을 넣는 순간 그 값이 멘션 줄 번호로 바뀌어
//   두 번째 사람부터 빠짐 (2026-12-21 테스트에서 발견) → 같은 트랜잭션 안의 "그 방 · 그 사람의 마지막 글" 로
export async function saveMemberMessage({ roomId, userId, content, mentions = [] }) {
  const metadata = mentions.length ? JSON.stringify({ mentions }) : null;
  const list = [
    [
      `INSERT INTO messages (room_id, user_id, type, content, metadata)
       SELECT ?, ?, 'text', ?, ?
        WHERE EXISTS (
          SELECT 1
            FROM room_members m
            JOIN rooms r ON r.id = m.room_id
            JOIN users u ON u.id = m.user_id
           WHERE m.room_id = ? AND m.user_id = ? AND ${CAN_SEE_ROOM}
        )`,
      [roomId, userId, content, metadata, roomId, userId],
    ],
    [`${SELECT_MESSAGE} WHERE m.id = last_insert_rowid() AND changes() = 1`],
  ];
  if (mentions.length) {
    list.push([
      `INSERT OR IGNORE INTO message_mentions (message_id, user_id)
       SELECT (SELECT MAX(x.id) FROM messages x WHERE x.room_id = ? AND x.user_id = ?), m.user_id
         FROM room_members m
         JOIN rooms r ON r.id = m.room_id
         JOIN users u ON u.id = m.user_id
        WHERE (SELECT changes()) = 1 -- 줄마다 다시 재지 않게 한 번만 (넣을수록 값이 바뀔 수 있음)
          AND m.room_id = ? AND m.user_id IN (SELECT value FROM json_each(?))
          AND m.user_id <> ? AND u.role <> 'bot' AND ${CAN_SEE_ROOM}`,
      [roomId, userId, roomId, JSON.stringify(mentions), userId],
    ]);
  }
  const [, read] = await batch(list);
  const row = read.results[0];
  return row ? toMessage(parseRow(row)) : null;
}

// 보낸 쪽이 준 멘션 목록 정리: 양의 정수만, 겹치면 하나, 나 빼고, 20명까지
export const MENTION_MAX = 20;
export function cleanMentions(list, senderId) {
  if (!Array.isArray(list)) return [];
  const ids = list.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0 && n !== senderId);
  return [...new Set(ids)].slice(0, MENTION_MAX);
}

// 나를 언급한 메시지 (홈): 아직 확인 안 한 것만 최근 limit개 + 전체 개수
//   확인 = 그 방을 읽음 (책갈피가 그 글 이상) → 목록에서 빠짐 (2026-12-21 사용자 요청: 확인하면 삭제)
//   지금 참여 중이고 볼 수 있는 방만, 지운 글은 뺌. 멘션 기록(message_mentions)은 지우지 않고 화면에서만 뺀다
export async function listMyMentions(userId, limit = 20) {
  const from = `
      FROM message_mentions mm
      JOIN messages m ON m.id = mm.message_id AND m.deleted_at IS NULL
      JOIN rooms r ON r.id = m.room_id
      JOIN room_members me ON me.room_id = r.id AND me.user_id = mm.user_id
      JOIN users u ON u.id = mm.user_id
      LEFT JOIN users s ON s.id = m.user_id
     WHERE mm.user_id = ? AND ${CAN_SEE_ROOM}
       AND COALESCE(me.last_read_message_id, 0) < m.id`;
  const [rows] = await pool.query(
    `SELECT m.id, m.room_id AS roomId, m.content, m.created_at AS createdAt, r.type AS roomType, r.name AS roomName,
            s.id AS senderId, s.nickname AS senderName
       ${from}
      ORDER BY m.id DESC LIMIT ?`,
    [userId, limit],
  );
  const [[count]] = await pool.query(`SELECT COUNT(*) AS n ${from}`, [userId]);
  return {
    mentions: rows.map((r) => ({
      id: r.id,
      roomId: r.roomId,
      roomType: r.roomType,
      roomName: r.roomName,
      content: r.content,
      createdAt: r.createdAt,
      user: r.senderId ? { id: r.senderId, nickname: r.senderName } : null,
    })),
    unread: Number(count?.n ?? 0),
  };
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
