// 요청을 회사 객체로 보낼 때 쓰는 것 (멀티 테넌시, 2026-12-18)
// 회사 하나 = Durable Object 하나 (클래스 이름은 예전 그대로 Realtime — 실시간 + 그 회사 DB + API). 이름은 company:<회사 코드>
// 회사 정보는 index.js(입구)가 머리글로 붙여 보낸다. 화면이 보낸 같은 이름의 머리글은 지우고 붙이므로 화면이 꾸며 낼 수 없다
export const cellName = (slug) => `company:${slug}`;
export const cellStub = (env, slug) => env.REALTIME.get(env.REALTIME.idFromName(cellName(slug)));

const H = { slug: 'X-TT-Company', name: 'X-TT-Company-Name', bootstrap: 'X-TT-Bootstrap', verified: 'X-TT-Verified-Email' };

// bootstrap: 새 회사의 첫 사람(최종 관리자) 만들기 — index.js 의 POST /api/platform/companies 만 붙임
//   verifiedEmail: 입구가 코드로 확인한 최종 관리자 메일 → 회사 메일 "인증됨"으로 저장
export function tenantRequest(request, company, { bootstrap = false, verifiedEmail = null } = {}) {
  const headers = new Headers(request.headers);
  for (const k of [...headers.keys()]) if (k.toLowerCase().startsWith('x-tt-')) headers.delete(k);
  headers.set(H.slug, company.slug);
  headers.set(H.name, encodeURIComponent(company.name));
  if (bootstrap) headers.set(H.bootstrap, '1');
  if (bootstrap && verifiedEmail) headers.set(H.verified, verifiedEmail);
  return new Request(request, { headers });
}

export function readTenant(request) {
  const slug = request.headers.get(H.slug);
  return slug ? { slug, name: decodeURIComponent(request.headers.get(H.name) ?? slug) } : null;
}

export const isBootstrap = (request) => request.headers.get(H.bootstrap) === '1';
export const verifiedEmailOf = (request) => request.headers.get(H.verified);
