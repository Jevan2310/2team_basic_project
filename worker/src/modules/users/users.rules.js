// 이름·부서 입력 규칙 (회원가입과 프로필 수정이 같이 쓴다)
// 부서가 목록(departments)에 있는지는 DB 외래 키가 확인한다 → isUnknownDepartment 로 오류를 알아본다
// partial: true 면 보낸 칸만 검사 (프로필 수정), false 면 이름은 꼭 있어야 함 (회원가입)
export function checkProfile({ nickname, department, ...rest }, { partial = false } = {}) {
  if (partial && nickname === undefined && department === undefined && CONTACT_KEYS.every((k) => rest[k] === undefined)) return '바꿀 내용이 없어요.';
  const contactError = checkContact(rest, { partial });
  if (contactError) return contactError;
  if (!(partial && nickname === undefined)) {
    if (typeof nickname !== 'string' || !nickname.trim() || nickname.trim().length > 20) return '이름은 1~20자예요.';
  }
  if (department != null && typeof department !== 'string') return '부서를 목록에서 골라 주세요.';
  if (department != null && String(department).length > 50) return '부서는 50자 이하예요.';
  return null;
}

export const UNKNOWN_DEPARTMENT = '목록에 없는 부서예요.';
export const isUnknownDepartment = (err) => err?.code === 'ER_NO_REFERENCED_ROW_2';

// ── 연락처 ── 회사 메일·사내 전화번호 필수, 구글 메일·핸드폰 선택 (선택 칸은 빈 글자면 지움)
// partial(프로필 수정): 보낸 칸만 검사, 필수 칸을 비울 수는 없음 / 아니면(회원가입) 필수 칸이 꼭 있어야 함
export const CONTACT_KEYS = ['workEmail', 'googleEmail', 'officePhone', 'mobilePhone'];
const CONTACT_RULES = {
  workEmail: { label: '회사 메일', obj: '회사 메일을', required: true, type: 'email' },
  googleEmail: { label: '구글 메일', obj: '구글 메일을', required: false, type: 'email' },
  officePhone: { label: '사내 전화번호', obj: '사내 전화번호를', required: true, type: 'phone', minDigits: 3 },
  mobilePhone: { label: '핸드폰 번호', obj: '핸드폰 번호를', required: false, type: 'phone', minDigits: 9 },
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+()\- ]{3,20}$/;

export function checkContact(values, { partial = false } = {}) {
  for (const key of CONTACT_KEYS) {
    const rule = CONTACT_RULES[key];
    const v = values[key];
    if (partial && v === undefined) continue;
    const text = typeof v === 'string' ? v.trim() : v == null ? '' : null;
    if (text === null) return `${rule.obj} 확인해 주세요.`;
    if (!text) {
      if (rule.required) return `${rule.obj} 꼭 넣어 주세요.`;
      continue;
    }
    if (rule.type === 'email' && (text.length > 254 || !EMAIL_RE.test(text))) return `${rule.label} 주소를 확인해 주세요.`;
    if (rule.type === 'phone' && (!PHONE_RE.test(text) || text.replace(/\D/g, '').length < rule.minDigits)) {
      return `${rule.label}는 숫자와 - 로 적어 주세요. (예: ${key === 'officePhone' ? '02-123-4567 또는 내선 1234' : '010-1234-5678'})`;
    }
  }
  return null;
}

// 저장할 모양: 이메일은 소문자, 빈 글자는 null. 보낸 칸만
export function cleanContact(values) {
  const out = {};
  for (const key of CONTACT_KEYS) {
    if (values[key] === undefined) continue;
    const text = String(values[key] ?? '').trim();
    out[key] = text ? (key.endsWith('Email') ? text.toLowerCase() : text) : null;
  }
  return out;
}
