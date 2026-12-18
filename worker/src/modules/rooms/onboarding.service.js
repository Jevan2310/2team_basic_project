import { pool } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { isAdmin } from '../../lib/roles.js';
import { findMember, joinRoom, leaveRoom, listViewerIds } from './rooms.service.js';

// ── 신규 입사자 안내 방 (2026-12-18) ──
// 회사에 하나. 부서가 아직 없는 사람(가입한 신규 입사자)이 들어가고, 안내하는 인사팀 · 부서를 정하는 관리자가 같이 있다.
// 부서방처럼 직접 들어가거나 나가지 않고, 방 목록을 받을 때(GET /api/rooms) "지금 조건"에 맞춰 자동으로 들어가고 빠진다
//   → 관리자가 조직도에서 부서를 정해 주면 다음 접속 때 이 방에서 빠지고 새 부서방으로 간다.
// 보이는 조건은 rooms.access.js 의 CAN_SEE_ROOM (여기 조건과 같게 유지)
export const ONBOARDING_ROOM = { name: '신규 입사자 안내', hostDepartment: '인사팀', key: 'onboarding' };

// 이 방에 있어야 하는 사람인지 (봇 제외)
export function belongsToOnboarding(user) {
  if (!user || user.role === 'bot') return false;
  return !user.department || user.department === ONBOARDING_ROOM.hostDepartment || isAdmin(user);
}

// 방이 없으면 만든다. direct_key 가 UNIQUE 라 둘이 동시에 와도 하나만 생긴다 (1:1 방 키와 겹치지 않게 'onboarding')
async function ensureRoom() {
  await pool.query("INSERT OR IGNORE INTO rooms (name, type, direct_key) VALUES (?, 'onboarding', ?)", [ONBOARDING_ROOM.name, ONBOARDING_ROOM.key]);
  const [[room]] = await pool.query("SELECT id FROM rooms WHERE type = 'onboarding' AND direct_key = ?", [ONBOARDING_ROOM.key]);
  return room ?? null;
}

// user: 방금 DB 에서 읽은 사용자 (c.get('user'))
export async function syncOnboardingRoom(user) {
  const should = belongsToOnboarding(user);
  const [[mine]] = await pool.query(
    "SELECT r.id FROM room_members m JOIN rooms r ON r.id = m.room_id AND r.type = 'onboarding' WHERE m.user_id = ?",
    [user.id],
  );
  if (mine && !should) {
    // 부서가 정해짐 → 빠지기. 열어 둔 탭이 있어도 새 메시지를 받지 않게 소켓 그룹에서도 뺀다
    if (await leaveRoom(mine.id, user.id)) {
      getIo().in(`user:${user.id}`).socketsLeave(`room:${mine.id}`);
      await tellOthers(mine.id, user, { change: 'leave', user: publicProfile(user) });
    }
    return;
  }
  if (mine || !should) return;
  const room = await ensureRoom();
  if (room && (await joinRoom(room.id, user.id))) {
    const member = await findMember(room.id, user.id);
    await tellOthers(room.id, user, { change: 'join', user: { ...publicProfile(user), ...member } });
  }
}

async function tellOthers(roomId, user, change) {
  const others = (await listViewerIds(roomId)).filter((id) => id !== user.id).map((id) => `user:${id}`);
  if (others.length) getIo().to(others).emit('room:members', { roomId, ...change });
}
