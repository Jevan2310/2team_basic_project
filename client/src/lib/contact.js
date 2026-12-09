// 연락처 칸 값 (회원가입·내 프로필 같이 씀, 화면은 components/users/ContactFields.jsx)
export const EMPTY_CONTACT = { workEmail: '', googleEmail: '', officePhone: '', mobilePhone: '' };
export const contactOf = (user) => ({
  workEmail: user?.workEmail ?? '',
  googleEmail: user?.googleEmail ?? '',
  officePhone: user?.officePhone ?? '',
  mobilePhone: user?.mobilePhone ?? '',
});
export const trimContact = (form) => ({
  workEmail: form.workEmail.trim(),
  googleEmail: form.googleEmail.trim(),
  officePhone: form.officePhone.trim(),
  mobilePhone: form.mobilePhone.trim(),
});


// 연락처 칸마다 틀린 곳 안내 (회원가입 화면에서 칸을 떠날 때 바로 보여 줌. 서버 users.rules.js checkContact 와 같은 규칙)
// 맞는 칸은 빠진 객체를 돌려준다: { workEmail?: '…', officePhone?: '…', … }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+()\- ]{3,20}$/;
export function contactErrors(form) {
  const e = {};
  const work = form.workEmail.trim();
  const google = form.googleEmail.trim();
  const office = form.officePhone.trim();
  const mobile = form.mobilePhone.trim();
  if (!work) e.workEmail = '회사 메일을 넣어 주세요.';
  else if (!EMAIL_RE.test(work)) e.workEmail = '메일 주소 모양을 확인해 주세요. (예: name@company.com)';
  if (google && !EMAIL_RE.test(google)) e.googleEmail = '메일 주소 모양을 확인해 주세요. (예: name@gmail.com)';
  if (!office) e.officePhone = '사내 전화번호를 넣어 주세요.';
  else if (!PHONE_RE.test(office) || office.replace(/\D/g, '').length < 3) e.officePhone = '숫자와 - 로 적어 주세요. (예: 02-123-4567 또는 1234)';
  if (mobile && (!PHONE_RE.test(mobile) || mobile.replace(/\D/g, '').length < 9)) e.mobilePhone = '숫자와 - 로 적어 주세요. (예: 010-1234-5678)';
  return e;
}
