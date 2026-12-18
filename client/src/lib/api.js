import { currentCompany } from './company.js';

// 세션이 끝난 이유 (서버 auth/session.service.js 의 SESSION_OVER 코드 → AuthContext 가 쓰는 이름)
const SESSION_OVER = { SESSION_REPLACED: 'replaced', SESSION_FORCED: 'forced', SESSION_ENDED: 'ended', SESSION_REVOKED: 'revoked' }; // revoked: 다른 기기에서 이 로그인을 끝냄 (2026-12-18)

// 서버 REST API 호출 도우미. 주소는 /api/... 만 쓰면 Vite 프록시가 서버로 넘겨 준다.
// body 가 파일(Blob)이면 그대로, 아니면 JSON 으로 보낸다.
// headers: 더 붙일 헤더 (예: 기억된 브라우저의 X-Trust-Token, 2026-12-18)
export async function api(path, { method = 'GET', body, token, headers } = {}) {
  const isFile = body instanceof Blob;
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': isFile ? body.type : 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
      // 어느 회사 요청인지 (멀티 테넌시, 2026-12-18 — lib/company.js). 서버는 쿠키로도 알지만 머리글이 먼저
      ...(currentCompany() ? { 'X-Company': currentCompany().slug } : {}),
    },
    body: isFile ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // status 를 붙여 둔다 → 부른 쪽이 "로그인 만료(401)"와 "서버·네트워크 문제"를 구분할 수 있게
  // code: 서버가 붙여 준 구분 값이 있으면 (예: google_reconnect → "다시 연결" 안내)
  // 임시 비밀번호 상태(403 MUST_CHANGE_PASSWORD)면 앱 전체에 알림 → AuthContext 가 새 비밀번호 화면으로 보냄 (2026-12-09).
  // 화면마다 빨간 오류 글을 띄우는 대신 한 곳에서 처리
  if (res.status === 403 && data.code === 'MUST_CHANGE_PASSWORD') window.dispatchEvent(new Event('auth:must-change-password'));
  // 보안 등록 필수(관리자 정책)에 걸림 → AuthContext 가 securityLocked 를 켜고 RequireAuth 가 설정 › 보안으로 보냄 (2026-12-18)
  if (res.status === 403 && data.code === 'SECURITY_REQUIRED') window.dispatchEvent(new Event('auth:security-required'));
  // 다른 곳에서 새로 로그인해서 이 토큰이 무효(401 SESSION_REPLACED, 2026-12-11) → AuthContext 가 안내와 함께 로그아웃
  // 관리자가 로그아웃시켰거나(SESSION_FORCED) 다른 탭에서 로그아웃한(SESSION_ENDED) 것도 이유와 함께 같은 곳으로 (2026-12-17).
  // token 도 같이 보냄: 로그아웃하고 바로 다시 로그인했을 때, 늦게 온 예전 토큰의 답이 새 로그인을 풀어 버리지 않게
  // 회사 코드가 없거나 없어진 회사 → 로그인 화면의 회사 코드 입력으로 (AuthContext)
  if (data.code === 'COMPANY_REQUIRED' || data.code === 'COMPANY_NOT_FOUND') window.dispatchEvent(new CustomEvent('company:missing', { detail: { code: data.code } }));
  const over = res.status === 401 && SESSION_OVER[data.code];
  if (over) window.dispatchEvent(new CustomEvent('auth:session-over', { detail: { reason: over, token } }));
  if (!res.ok) throw Object.assign(new Error(data.message ?? `요청 실패 (${res.status})`), { status: res.status, code: data.code, wait: data.wait });
  return data;
}
