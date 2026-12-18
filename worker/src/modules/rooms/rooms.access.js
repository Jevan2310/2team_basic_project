// 채팅방 권한 규칙을 모아 둔 파일. "누가 이 방을 볼 수 있나 / 나갈 수 있나"는 여기만 고치면 전체에 적용된다.

// 방을 볼 수 있는 조건 (SQL 조각). 쓰는 쪽에서 rooms 를 r, users 를 u 로 이름 붙여야 한다.
//  - group      단체방   : 모두
//  - bot        봇 방    : 방 주인만
//  - direct     1:1 방   : 참여자로 등록된 두 사람만 (나가면 참여 기록이 빠져서 목록에서 사라짐. 대화는 남음 → direct.service.js)
//  - department 부서방   : "지금" 그 부서인 사람만
//    → 참여 기록(room_members)이 남아 있어도 부서가 바뀌면 바로 못 본다. 부서가 NULL 이면 비교 결과가 거짓이라 역시 못 본다.
//    + 최종 관리자(owner)는 모든 부서방을 본다 (2026-12-18). 열면 참여(POST /join), 자기 부서가 아닌 방은 나갈 수 있음
//      단 지운 부서의 방(department 가 NULL 로 남은 방)은 최종 관리자에게도 안 보임
//  - onboarding 신규 입사자 안내 (2026-12-18): 부서가 없는 사람(신규 입사자) + 인사팀 + 관리자 — onboarding.service.js 와 같은 조건
// 여기 없는 종류의 방은 아무에게도 안 보인다 (새 종류를 만들 때 실수로 공개되는 것 방지)
export const CAN_SEE_ROOM = `(
  r.type = 'group'
  OR (r.type = 'bot' AND r.owner_id = u.id)
  OR (r.type = 'direct' AND EXISTS (SELECT 1 FROM room_members dm WHERE dm.room_id = r.id AND dm.user_id = u.id))
  OR (r.type = 'department' AND (r.department = u.department OR (u.role = 'owner' AND r.department IS NOT NULL)))
  OR (r.type = 'onboarding' AND u.role <> 'bot' AND (u.department IS NULL OR u.department = '인사팀' OR u.role IN ('admin', 'owner')))
)`;

// 나갈 수 없는 방과 안내 문구. 여기 없는 종류(group, direct)는 나갈 수 있다.
// 부서방은 "내 부서" 방만 막는다 → 최종 관리자가 들어가 본 다른 부서방은 나갈 수 있음
// 1:1 방은 나가도 대화를 지우지 않는다: 내 목록에서만 사라지고, 다시 대화를 시작하거나 상대가 메시지를 보내면 돌아온다
const LEAVE_BLOCKED = {
  bot: '봇 방은 나갈 수 없어요.',
  department: '부서방은 나갈 수 없어요.',
  onboarding: '신규 입사자 안내 방은 나갈 수 없어요. 부서가 정해지면 자동으로 빠져요.',
};

// 나갈 수 없으면 이유(문구), 나갈 수 있으면 null. user: 나가려는 사람
export function leaveBlockedReason(room, user) {
  if (room.type === 'department' && user?.role === 'owner' && room.department !== user.department) return null;
  return LEAVE_BLOCKED[room.type] ?? null;
}
