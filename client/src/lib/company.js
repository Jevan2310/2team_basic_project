import { useSyncExternalStore } from 'react';

// 지금 브라우저가 쓰는 회사 (멀티 테넌시, 2026-12-18)
// 슬랙의 워크스페이스처럼, 로그인 화면에서 회사 코드를 한 번 넣으면 이 브라우저가 기억한다 (로그아웃해도 그대로, "회사 바꾸기"로만 바뀜)
//   localStorage tt.company = { slug, name }      화면이 쓰는 값
//   쿠키 tt_company = slug                         <img> · 다운로드 · 구글 연동처럼 머리글을 못 붙이는 요청도 서버가 회사를 알게
// 요청마다 X-Company 머리글로도 보냄 (lib/api.js), 실시간은 /ws?company= (lib/socket.js)
// 서버는 회사가 다른 로그인 표를 거절하므로, 회사를 바꾸면 다시 로그인해야 한다
const KEY = 'tt.company';
const COOKIE = 'tt_company';

function writeCookie(slug) {
  document.cookie = slug ? `${COOKIE}=${encodeURIComponent(slug)}; path=/; max-age=31536000; samesite=lax` : `${COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function currentCompany() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return c?.slug ? c : null;
  } catch {
    return null;
  }
}

export function setCompany(company) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ slug: company.slug, name: company.name }));
  } catch {
    // 저장이 막힌 브라우저 — 쿠키만으로도 동작
  }
  writeCookie(company.slug);
  snapshot = currentCompany();
  window.dispatchEvent(new Event('company:changed'));
}

export function clearCompany() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 무시
  }
  writeCookie(null);
  snapshot = null;
  window.dispatchEvent(new Event('company:changed'));
}

// 회사 코드 확인 → { slug, name } (없으면 오류 — message 를 그대로 보여 주면 됨)
export async function lookupCompany(slug) {
  const code = String(slug ?? '').trim().toLowerCase();
  const res = await fetch(`/api/platform/companies/${encodeURIComponent(code)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? '회사 코드를 확인하지 못했어요.');
  return data.company;
}

// 회사 찾기 (로그인 화면 자동 완성): 이름 일부 · 코드 앞부분 → [{ slug, name }] 최대 5개
export async function searchCompanies(text) {
  const res = await fetch(`/api/platform/companies?q=${encodeURIComponent(String(text ?? '').trim())}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? '회사를 찾지 못했어요.');
  return data.companies ?? [];
}

// 회사 코드 규칙 (서버 tenant/platform.js SLUG_RULE 과 같게)
export const COMPANY_SLUG_RULE = /^[a-z][a-z0-9-]{2,19}$/;

// 멀티 테넌시 전부터 쓰던 브라우저(예전 로그인 표가 남아 있음)는 첫 회사(TechUP)로 정해 둔다 → 팀원들이 회사 코드를 몰라도 이어서 쓰게.
// 예전 표에는 회사 코드가 없어서 서버가 거절하므로 한 번은 다시 로그인해야 함
const LEGACY = { slug: 'techup', name: 'TechUP' };
try {
  if (!currentCompany() && localStorage.getItem('chat.token')) localStorage.setItem(KEY, JSON.stringify(LEGACY));
} catch {
  // 저장이 막힌 브라우저
}

// 페이지를 열 때 한 번: localStorage 에는 있는데 쿠키가 지워졌으면 다시 맞춤
const saved = currentCompany();
if (saved) writeCookie(saved.slug);

// 화면에서 지금 회사를 쓰는 훅 (바뀌면 다시 그림 — 다른 탭에서 바꾼 것도)
let snapshot = saved;
function subscribe(onChange) {
  const update = () => {
    snapshot = currentCompany();
    onChange();
  };
  window.addEventListener('company:changed', update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener('company:changed', update);
    window.removeEventListener('storage', update);
  };
}
export const useCompany = () => useSyncExternalStore(subscribe, () => snapshot);
