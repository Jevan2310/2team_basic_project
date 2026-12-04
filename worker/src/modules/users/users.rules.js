// 이름·부서 입력 규칙 (회원가입과 프로필 수정이 같이 쓴다)
// 부서가 목록(departments)에 있는지는 DB 외래 키가 확인한다 → isUnknownDepartment 로 오류를 알아본다
// partial: true 면 보낸 칸만 검사 (프로필 수정), false 면 이름은 꼭 있어야 함 (회원가입)
// 이메일·전화는 선택 (빈 글자면 지움)
export function checkProfile({ nickname, department, email, phone }, { partial = false } = {}) {
  if (partial && [nickname, department, email, phone].every((v) => v === undefined)) return '바꿀 내용이 없어요.';
  if (email != null && email !== '') {
    if (typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return '이메일 주소를 확인해 주세요.';
  }
  if (phone != null && phone !== '') {
    if (typeof phone !== 'string' || !/^\+?[0-9][0-9 -]{6,18}[0-9]$/.test(phone.trim())) return '연락처는 숫자와 - 로 적어 주세요. (예: 010-1234-5678)';
  }
  if (!(partial && nickname === undefined)) {
    if (typeof nickname !== 'string' || !nickname.trim() || nickname.trim().length > 20) return '이름은 1~20자예요.';
  }
  if (department != null && typeof department !== 'string') return '부서를 목록에서 골라 주세요.';
  if (department != null && String(department).length > 50) return '부서는 50자 이하예요.';
  return null;
}

export const UNKNOWN_DEPARTMENT = '목록에 없는 부서예요.';
export const isUnknownDepartment = (err) => err?.code === 'ER_NO_REFERENCED_ROW_2';
