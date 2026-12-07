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

