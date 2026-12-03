import { pool, withTx } from '../../db.js';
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
// 방 만들기와 두 사람 참여를 한 트랜잭션으로 묶어서 "한 명만 들어간 1:1 방"이 생기지 않게 한다
export async function getOrCreateDirectRoom(userId, partnerId) {
  const key = directKey(userId, partnerId);
  const { roomId, isNew } = await withTx(async (conn) => {
    // name 은 알림에 쓰는 공통 이름. 화면에 보이는 이름(상대 이름)은 withPartner 가 채운다
    const [result] = await conn.query("INSERT IGNORE INTO rooms (name, type, created_by, direct_key) VALUES ('1:1 대화', 'direct', ?, ?)", [userId, key]);
    const [[row]] = await conn.query('SELECT id FROM rooms WHERE direct_key = ?', [key]);
    await conn.query('INSERT IGNORE INTO room_members (room_id, user_id) VALUES (?, ?), (?, ?)', [row.id, userId, row.id, partnerId]);
    return { roomId: row.id, isNew: result.affectedRows === 1 };
  });
  return { room: await findRoom(roomId), isNew };
}

// 1:1 방에 상대 정보를 붙이고, 방 이름을 "보는 사람 기준 상대 이름"으로 바꾼다. 다른 종류의 방은 그대로 둔다
export async function withPartner(rooms, userId) {
  const ids = rooms.filter((r) => r.type === 'direct').map((r) => r.id);
  if (!ids.length) return rooms;
  const [rows] = await pool.query(
    `SELECT m.room_id AS roomId, u.id, u.nickname, u.department, u.role, u.avatar_url AS avatarUrl
       FROM room_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.room_id IN (?) AND m.user_id <> ?`,
    [ids, userId],
  );
  const partners = new Map(rows.map(({ roomId, ...partner }) => [roomId, partner]));
  return rooms.map((r) => {
    if (r.type !== 'direct') return r;
    const partner = partners.get(r.id) ?? null; // 계정이 지워진 상대면 null
    return { ...r, partner, name: partner?.nickname ?? '(알 수 없음)' };
  });
}
