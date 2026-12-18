// 가입 동의 항목 — 화면(client)과 서버(worker)가 같이 쓴다 (2026-12-15)
// 약관 내용을 바꾸면 그 항목의 version 을 올린다 → 예전 화면에서 보낸 가입은 서버가 409 로 돌려보냄 (새로고침 안내).
// 전문은 client/src/legal/LegalTexts.jsx (지금은 예시 문구)
export const CONSENT_ITEMS = [
  { id: 'terms', label: '이용약관', required: true, version: '2026-12-15' },
  { id: 'privacy', label: '개인정보 수집 · 이용', required: true, version: '2026-12-15' },
];

// 서버 검사: agreements = { terms: true, privacy: true }, versions = { terms: '2026-12-15', ... }
// → { status, message } (틀렸을 때) | null (괜찮음)
export function consentError(agreements, versions) {
  const a = agreements && typeof agreements === 'object' ? agreements : {};
  const v = versions && typeof versions === 'object' ? versions : {};
  for (const item of CONSENT_ITEMS) {
    if (item.required && a[item.id] !== true) return { status: 400, message: `${item.label}에 동의해 주세요.` };
  }
  for (const item of CONSENT_ITEMS) {
    if (v[item.id] !== item.version) return { status: 409, message: '약관이 바뀌었어요. 화면을 새로고침한 뒤 다시 가입해 주세요.' };
  }
  return null;
}

// 화면에서 보낼 버전 값 { terms: '…', privacy: '…' }
export const currentConsentVersions = () => Object.fromEntries(CONSENT_ITEMS.map((i) => [i.id, i.version]));

// 보안 서약 (2026-12-18) — 설정 › 보안을 처음 쓸 때 동의. 기록은 user_consents (doc = 'security_pledge')
// 내용(client/src/legal/SecurityPledge.jsx)을 바꾸면 version 을 올린다 → 모두 다시 동의해야 보안 등록 필수에서 풀림
export const SECURITY_PLEDGE = { id: 'security_pledge', label: '보안 서약', version: '2026-12-18' };
