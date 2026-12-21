import { pool, batch } from '../../lib/db.js';
import { CAN_SEE_ROOM } from './rooms.access.js';

// 방 목록 + 참여자 수 + 내가 들어가 있는지 + 안 읽은 개수 (내가 볼 수 있는 방만 → rooms.access.js, 봇 방이 맨 위)
// 안 읽은 개수 = 내 책갈피(last_read_message_id)보다 뒤에 온, 남이 보낸 일반 메시지 수
// 마지막 메시지 (2026-12-21, 채팅 팝업 목록의 미리보기 · 시간): 내가 참여한 방만, 시스템 글 · 지운 글 빼고 80자까지
// 즐겨찾기 (2026-12-21 홈 개편, room_favorites): 내가 참여 중인 방만 favorite = true, favoritedAt = 추가한 시각 (홈은 이 순서로)
export async function listRooms(userId) {
  const [rows] = await pool.query(
    `SELECT r.id, COALESCE(r.department, r.name) AS name, r.type, r.department, r.created_at AS createdAt,
            (SELECT COUNT(*) FROM room_members m JOIN users u ON u.id = m.user_id
              WHERE m.room_id = r.id AND ${CAN_SEE_ROOM}) AS memberCount,
            (me.user_id IS NOT NULL) AS joined,
            CASE WHEN me.user_id IS NULL THEN 0 ELSE (
              SELECT COUNT(*) FROM messages msg
               WHERE msg.room_id = r.id
                 AND msg.id > COALESCE(me.last_read_message_id, 0)
                 AND msg.type <> 'system'
                 AND msg.deleted_at IS NULL
                 AND (msg.user_id IS NULL OR msg.user_id <> ?)
            ) END AS unreadCount,
            lm.type AS lastType, substr(lm.content, 1, 80) AS lastText, lm.created_at AS lastAt,
            lm.user_id AS lastUserId, lu.nickname AS lastBy,
            CASE WHEN me.user_id IS NULL THEN NULL ELSE fav.created_at END AS favoritedAt
       FROM rooms r
       JOIN users u ON u.id = ?
       LEFT JOIN room_members me ON me.room_id = r.id AND me.user_id = u.id
       LEFT JOIN messages lm ON me.user_id IS NOT NULL AND lm.id = (
         SELECT MAX(x.id) FROM messages x WHERE x.room_id = r.id AND x.type <> 'system' AND x.deleted_at IS NULL
       )
       LEFT JOIN users lu ON lu.id = lm.user_id
       LEFT JOIN room_favorites fav ON fav.room_id = r.id AND fav.user_id = u.id
      WHERE ${CAN_SEE_ROOM}
      ORDER BY r.type = 'bot' DESC, r.id`,
    [userId, userId],
  );
  return rows.map(({ lastType, lastText, lastAt, lastUserId, lastBy, ...r }) => ({
    ...r,
    joined: Boolean(r.joined),
    favorite: Boolean(r.favoritedAt),
    lastMessage: lastAt ? { type: lastType, content: lastText ?? '', createdAt: lastAt, userId: lastUserId, nickname: lastBy } : null,
  }));
}

// 즐겨찾기 켜기 · 끄기 (2026-12-21 홈 개편). 켜기는 참여 중인 방만 (확인은 routes 에서), 끄기는 언제나
// 이미 같은 상태면 아무 일 없음 → 결과: 지금 상태 (true/false)
export async function setFavorite(roomId, userId, on) {
  if (on) await pool.query('INSERT OR IGNORE INTO room_favorites (user_id, room_id) VALUES (?, ?)', [userId, roomId]);
  else await pool.query('DELETE FROM room_favorites WHERE user_id = ? AND room_id = ?', [userId, roomId]);
  const [rows] = await pool.query('SELECT created_at AS favoritedAt FROM room_favorites WHERE user_id = ? AND room_id = ?', [userId, roomId]);
  return { favorite: rows.length > 0, favoritedAt: rows[0]?.favoritedAt ?? null };
}

export async function findRoom(roomId) {
  const [rows] = await pool.query(
    // 부서방 이름은 항상 지금 부서 이름 (부서 이름이 바뀌면 같이 바뀜)
    'SELECT id, COALESCE(department, name) AS name, type, created_by AS createdBy, owner_id AS ownerId, department, created_at AS createdAt FROM rooms WHERE id = ?',
    [roomId],
  );
  return rows[0] ?? null;
}

// 이 사람이 볼 수 있는 방인지 (아직 참여 전이어도 됨). 규칙은 rooms.access.js
export async function canSeeRoom(roomId, userId) {
  const [rows] = await pool.query(`SELECT 1 FROM rooms r JOIN users u ON u.id = ? WHERE r.id = ? AND ${CAN_SEE_ROOM}`, [userId, roomId]);
  return rows.length > 0;
}

// 이 방을 볼 수 있는 사람 id 목록 (방 소식을 볼 수 있는 사람에게만 보낼 때)
export async function listViewerIds(roomId) {
  const [rows] = await pool.query(`SELECT u.id FROM rooms r JOIN users u WHERE r.id = ? AND ${CAN_SEE_ROOM}`, [roomId]);
  return rows.map((r) => r.id);
}

// 참여자 목록. 참여 기록이 있어도 지금 볼 수 없는 사람(부서를 옮긴 사람)은 뺀다
export async function listMembers(roomId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nickname, u.department, u.role, u.avatar_url AS avatarUrl, COALESCE(u.title, u.position) AS title, m.joined_at AS joinedAt,
            m.last_read_message_id AS lastReadMessageId
       FROM room_members m
       JOIN users u ON u.id = m.user_id
       JOIN rooms r ON r.id = m.room_id
      WHERE m.room_id = ? AND ${CAN_SEE_ROOM}
      ORDER BY m.joined_at`,
    [roomId],
  );
  return rows;
}

// 참여자인지 = 참여 기록이 있고 + 지금도 볼 수 있는 방 (메시지 읽기·보내기·반응이 모두 이 확인을 거친다)
export async function isMember(roomId, userId) {
  const [rows] = await pool.query(
    `SELECT 1
       FROM room_members m
       JOIN rooms r ON r.id = m.room_id
       JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? AND m.user_id = ? AND ${CAN_SEE_ROOM}`,
    [roomId, userId],
  );
  return rows.length > 0;
}

// 방 만들기 + 만든 사람 자동 참여 (D1 batch = 둘 다 성공하거나 둘 다 취소)
// 같은 batch 안이라 last_insert_rowid() 가 방금 만든 방 번호
export async function createRoom(name, userId) {
  const [made] = await batch([
    ["INSERT INTO rooms (name, type, created_by) VALUES (?, 'group', ?)", [name, userId]],
    ['INSERT INTO room_members (room_id, user_id) VALUES (last_insert_rowid(), ?)', [userId]],
  ]);
  return findRoom(made.meta.last_row_id);
}

// 단체 채팅 삭제. 실제로 지웠으면 true
// 메시지·참여 기록·반응은 FK 의 ON DELETE CASCADE 로 같이 지워진다 (0001_schema.sql)
// type='group' 조건을 SQL 에도 넣어 둔다 → 라우트 확인을 빠뜨려도 부서방·1:1 방·봇 방은 지워지지 않음
export async function deleteGroupRoom(roomId) {
  const [result] = await pool.query("DELETE FROM rooms WHERE id = ? AND type = 'group'", [roomId]);
  return result.affectedRows >= 1; // 같이 지워진 메시지 수까지 세는 경우가 있어 >= 1
}

// 참여. 새로 들어왔으면 true, 이미 있었으면 false
// 책갈피는 지금 방의 마지막 메시지로 → 들어오기 전 메시지는 "안 읽음"으로 세지 않는다
export async function joinRoom(roomId, userId) {
  const [result] = await pool.query(
    `INSERT OR IGNORE INTO room_members (room_id, user_id, last_read_message_id)
     VALUES (?, ?, (SELECT MAX(id) FROM messages WHERE room_id = ?))`,
    [roomId, userId, roomId],
  );
  return result.affectedRows === 1;
}

// 초대할 수 있는 사람만 골라내기: 실제로 있는 사람 + 봇이 아님 + 아직 이 방 참여자가 아님.
// 돌려주는 값: 그 사람들의 공개 정보 (id 순서는 받은 순서와 상관없이 이름 순)
export async function invitableUsers(roomId, userIds) {
  if (!userIds.length) return [];
  const [rows] = await pool.query(
    `SELECT u.id, u.nickname, u.department, u.role, u.avatar_url AS avatarUrl
       FROM users u
      WHERE u.id IN (?) AND u.role <> 'bot'
        AND NOT EXISTS (SELECT 1 FROM room_members m WHERE m.room_id = ? AND m.user_id = u.id)
      ORDER BY u.nickname`,
    [userIds, roomId],
  );
  return rows;
}

// 한 사람의 참여 정보 (방금 들어온 사람의 실제 책갈피를 다른 사람들에게 알려 줄 때)
export async function findMember(roomId, userId) {
  const [rows] = await pool.query(
    `SELECT last_read_message_id AS lastReadMessageId, joined_at AS joinedAt
       FROM room_members WHERE room_id = ? AND user_id = ?`,
    [roomId, userId],
  );
  return rows[0] ?? null;
}

// 나가기. 실제로 나갔으면 true
export async function leaveRoom(roomId, userId) {
  const [result] = await pool.query('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [roomId, userId]);
  return result.affectedRows === 1;
}

// 읽음 처리: 책갈피를 messageId 로 옮긴다 (앞으로만, 그 방의 메시지일 때만). 옮겼으면 true
export async function markRead(roomId, userId, messageId) {
  const [result] = await pool.query(
    `UPDATE room_members
        SET last_read_message_id = ?
      WHERE room_id = ? AND user_id = ?
        AND (last_read_message_id IS NULL OR last_read_message_id < ?)
        AND EXISTS (SELECT 1 FROM messages WHERE id = ? AND room_id = ?)`,
    [messageId, roomId, userId, messageId, messageId, roomId],
  );
  return result.affectedRows === 1;
}

// 방 참여자 id 목록 (알림 보낼 때). 지금 볼 수 없는 사람은 빼서 예전 부서방 알림이 가지 않게
export async function listMemberIds(roomId) {
  const [rows] = await pool.query(
    `SELECT u.id
       FROM room_members m
       JOIN rooms r ON r.id = m.room_id
       JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? AND ${CAN_SEE_ROOM}`,
    [roomId],
  );
  return rows.map((r) => r.id);
}
