import { pool, batch } from '../../lib/db.js';
import { findRoom } from './rooms.service.js';

// ── 1:1 대화방 ──
// 같은 두 사람의 방은 하나만. 두 사람 id 를 "작은id:큰id" 로 적은 direct_key(UNIQUE)로 막는다.
// → 누가 먼저 눌렀든, 둘이 동시에 눌렀든 같은 방이 열린다
const directKey = (a, b) => `${Math.min(a, b)}:${Math.max(a, b)}`;

// 1:1 대화를 할 수 있는 상대인지 (있는 사람이고, 봇 계정이 아님)
export async function canChatWith(userId) {
  const [rows] = await pool.query("SELECT 1 FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  return rows.length > 0;
}

// 방을 찾고, 없으면 만든다 → { room, isNew }
// 방 만들기와 두 사람 참여를 한 batch(트랜잭션)로 묶어서 "한 명만 들어간 1:1 방"이 생기지 않게 한다
//
// 나갔던 1:1 방 (대화는 남아 있음):
//  - 내가 다시 열면 나만 다시 들어간다. 상대가 나가 둔 상태면 상대는 그대로 둔다
//    (상대 목록에 갑자기 생기지 않게. 내가 메시지를 보내면 그때 restoreDirectPartner 가 되돌림)
//  - 다시 들어간 사람의 책갈피는 지금 마지막 메시지 → 예전 대화가 전부 "안 읽음"으로 세지지 않게
export async function getOrCreateDirectRoom(userId, partnerId) {
  const key = directKey(userId, partnerId);
  const lastId = '(SELECT MAX(id) FROM messages WHERE room_id = rooms.id)';
  // name 은 알림에 쓰는 공통 이름. 화면에 보이는 이름(상대 이름)은 withPartner 가 채운다
  const [made, , me, found] = await batch([
    ["INSERT OR IGNORE INTO rooms (name, type, created_by, direct_key) VALUES ('1:1 대화', 'direct', ?, ?)", [userId, key]],
    // 상대는 "방을 방금 만들었을 때만" 넣는다. changes() = 바로 앞 문장(방 만들기)이 바꾼 줄 수 → 1 이면 새 방
    [
      `INSERT OR IGNORE INTO room_members (room_id, user_id, last_read_message_id)
       SELECT id, ?, ${lastId} FROM rooms WHERE direct_key = ? AND changes() = 1`,
      [partnerId, key],
    ],
    // 나는 늘 (이미 있으면 그대로)
    [
      `INSERT OR IGNORE INTO room_members (room_id, user_id, last_read_message_id)
       SELECT id, ?, ${lastId} FROM rooms WHERE direct_key = ?`,
      [userId, key],
    ],
    ['SELECT id FROM rooms WHERE direct_key = ?', [key]],
  ]);
  // rejoined: 방은 있었는데 내가 나가 있다가 지금 다시 들어온 경우 (내 목록에 방을 다시 보여 줘야 함)
  const isNew = made.meta.changes === 1;
  return { room: await findRoom(found.results[0].id), isNew, rejoined: !isNew && me.meta.changes === 1 };
}

// 1:1 방에 메시지가 왔는데 상대가 나가 있으면 되돌린다 → 상대 목록에 대화가 다시 보이고 알림도 간다
// 책갈피는 이 메시지 바로 앞까지 → 예전 대화는 읽은 것으로, 이 메시지부터 "안 읽음"
// 되돌린 사람 id (없으면 null)
export async function restoreDirectPartner(room, senderId, messageId) {
  if (room.type !== 'direct') return null;
  const [rows] = await pool.query('SELECT direct_key AS directKey FROM rooms WHERE id = ?', [room.id]);
  const partnerId = (rows[0]?.directKey ?? '').split(':').map(Number).find((id) => id && id !== senderId);
  if (!partnerId || !(await canChatWith(partnerId))) return null;
  const [result] = await pool.query(
    `INSERT OR IGNORE INTO room_members (room_id, user_id, last_read_message_id)
     VALUES (?, ?, (SELECT MAX(id) FROM messages WHERE room_id = ? AND id < ?))`,
    [room.id, partnerId, room.id, messageId],
  );
  return result.affectedRows === 1 ? partnerId : null;
}

// 1:1 방에 상대 정보를 붙이고, 방 이름을 "보는 사람 기준 상대 이름"으로 바꾼다. 다른 종류의 방은 그대로 둔다
export async function withPartner(rooms, userId) {
  const ids = rooms.filter((r) => r.type === 'direct').map((r) => r.id);
  if (!ids.length) return rooms;
  // 상대는 참여 기록이 아니라 direct_key("작은id:큰id")로 찾는다 → 상대가 나가 있어도 이름이 보임
  const [rows] = await pool.query(
    `SELECT r.id AS roomId, u.id, u.nickname, u.department, u.role, u.avatar_url AS avatarUrl
       FROM rooms r
       JOIN users u ON u.id <> ? AND r.direct_key IN (u.id || ':' || ?, ? || ':' || u.id)
      WHERE r.id IN (?)`,
    // 글자 잇기(||)에 쓰는 내 id 는 문자열로 넘긴다 (숫자로 넘기면 "4.0" 처럼 붙을 수 있음)
    [userId, String(userId), String(userId), ids],
  );
  const partners = new Map(rows.map(({ roomId, ...partner }) => [roomId, partner]));
  return rooms.map((r) => {
    if (r.type !== 'direct') return r;
    const partner = partners.get(r.id) ?? null; // 계정이 지워진 상대면 null
    return { ...r, partner, name: partner?.nickname ?? '(알 수 없음)' };
  });
}
