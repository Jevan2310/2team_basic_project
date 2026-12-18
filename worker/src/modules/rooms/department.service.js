import { pool } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { isOwner } from '../../lib/roles.js';
import { findMember, joinRoom, leaveRoom, listViewerIds } from './rooms.service.js';

// ── 부서방 ──
// 부서마다 방 하나. 사람이 직접 만들거나 들어가지 않고, "지금 부서"에 맞춰 자동으로 들어가고 빠진다.
// 방 목록을 받을 때(GET /api/rooms) 부른다 → 가입·프로필 코드를 고치지 않아도
//   기존 사용자, 새로 가입한 사람, 부서가 바뀐 사람이 모두 처리된다.
// user: 방금 DB 에서 읽은 사용자 (req.user)
export async function syncDepartmentRoom(user) {
  // 내가 들어가 있는 부서방과, 그 방이 지금 내 부서 것인지
  const [mine] = await pool.query(
    `SELECT r.id, (r.department = u.department) AS isCurrent
       FROM room_members m
       JOIN rooms r ON r.id = m.room_id AND r.type = 'department'
       JOIN users u ON u.id = m.user_id
      WHERE m.user_id = ?`,
    [user.id],
  );

  // 최종 관리자는 모든 부서방을 볼 수 있다 (2026-12-18) → 아직 없는 부서방도 만들어 두고, 들어가 본 다른 부서방에서 빼지 않는다
  if (isOwner(user)) await ensureAllDepartmentRooms();

  // 1) 예전 부서방에서 빠지기 (isCurrent 가 0 또는 NULL). 최종 관리자는 나가기 버튼으로만 빠짐
  for (const { id } of isOwner(user) ? [] : mine.filter((r) => !r.isCurrent)) {
    if (!(await leaveRoom(id, user.id))) continue; // 다른 탭의 요청이 먼저 처리함
    // 그 방을 열어 둔 탭이 있어도 더는 새 메시지를 받지 않게 소켓 그룹에서 뺀다
    getIo().in(`user:${user.id}`).socketsLeave(`room:${id}`);
    await tellOthers(id, user, { change: 'leave', user: publicProfile(user) });
  }

  // 2) 지금 부서방에 들어가기 (평소에는 이미 들어가 있어서 여기서 끝)
  if (!user.department || mine.some((r) => r.isCurrent)) return;

  // 방이 없으면 만든다. department 가 UNIQUE 라 둘이 동시에 와도 하나만 생긴다
  const [made] = await pool.query("INSERT OR IGNORE INTO rooms (name, type, department) VALUES (?, 'department', ?)", [user.department, user.department]);
  const [[room]] = await pool.query("SELECT id FROM rooms WHERE type = 'department' AND department = ?", [user.department]);
  if (!room) return; // 그사이 부서가 없어짐

  if (made.affectedRows === 1) {
    // 새로 만든 방이면 부서 사람을 모두 넣는다 → 아직 접속 안 한 사람도 나중에 안 읽은 메시지로 보게
    await pool.query('INSERT OR IGNORE INTO room_members (room_id, user_id) SELECT ?, id FROM users WHERE department = ? ORDER BY id', [room.id, user.department]);
  } else if (await joinRoom(room.id, user.id)) {
    const member = await findMember(room.id, user.id);
    await tellOthers(room.id, user, { change: 'join', user: { ...publicProfile(user), ...member } });
  }
}

// 모든 부서의 방을 만든다 (이미 있으면 그대로). 새로 만든 방(참여자 0명)에는 그 부서 사람을 모두 넣는다
//   → 위의 "새로 만든 방" 처리와 같은 결과. 최종 관리자는 넣지 않는다 (열어 봐야 참여)
async function ensureAllDepartmentRooms() {
  const [made] = await pool.query("INSERT OR IGNORE INTO rooms (name, type, department) SELECT name, 'department', name FROM departments");
  if (!made.affectedRows) return; // 평소에는 모두 있어서 여기서 끝
  await pool.query(
    `INSERT OR IGNORE INTO room_members (room_id, user_id)
     SELECT r.id, u.id FROM rooms r JOIN users u ON u.department = r.department
      WHERE r.type = 'department' AND NOT EXISTS (SELECT 1 FROM room_members m WHERE m.room_id = r.id)
      ORDER BY r.id, u.id`,
  );
}

// 부서 사람들에게만 참여 변화를 알린다 (본인은 곧 새 목록을 받으므로 뺀다 → 참여자 수가 두 번 더해지지 않게)
async function tellOthers(roomId, user, change) {
  const others = (await listViewerIds(roomId)).filter((id) => id !== user.id).map((id) => `user:${id}`);
  if (others.length) getIo().to(others).emit('room:members', { roomId, ...change });
}
