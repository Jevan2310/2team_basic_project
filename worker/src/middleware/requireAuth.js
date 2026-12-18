import { verifyToken, findAuthUser, sessionValid } from '../modules/auth/auth.service.js';
import { SESSION_OVER, sessionOverReason, sessionTouchDue, touchSession } from '../modules/auth/session.service.js';
import { waitUntil } from '../env.js';
import { isSecurityLocked, allowedWhileLocked } from '../modules/security/securityGate.js';
import { rpFromRequest } from '../modules/security/passkey.service.js';

// 로그인한 사람만 통과 (Hono). 헤더 "Authorization: Bearer <토큰>" → c.get('user')
// 토큰이 틀리거나 만료면 401, DB 오류는 공통 오류 처리(500)로 (사용자가 괜히 로그아웃되지 않게)
const MUST_CHANGE_ALLOWED = new Set(['GET /api/auth/me', 'POST /api/users/me/password/verify', 'PUT /api/users/me/password']);
// 기기 관리 (2026-12-18): 임시 비밀번호 상태에서도 다른 기기를 보고 끊을 수 있게
const mustChangeAllowed = (method, path) => MUST_CHANGE_ALLOWED.has(`${method} ${path}`) || path === '/api/auth/sessions' || path.startsWith('/api/auth/sessions/');

export async function requireAuth(c, next) {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return c.json({ message: '로그인이 필요해요.' }, 401);
  let claims;
  try {
    claims = await verifyToken(token);
  } catch {
    return c.json({ message: '로그인이 만료됐어요. 다시 로그인해 주세요.' }, 401);
  }
  const found = await findAuthUser(claims.userId, claims.sid);
  if (!found) return c.json({ message: '없는 사용자예요. 다시 로그인해 주세요.' }, 401);
  // 이 토큰의 로그인이 끝났으면 401 (중복 로그인 허용 0029: 로그인마다 따로 — 로그아웃 · 다른 기기에서 끝냄 · 관리자 강제 로그아웃).
  // code 로 구분해서 화면이 이유에 맞는 안내를 띄우게 (lib/api.js)
  if (!sessionValid(found, claims.sid)) {
    const { code, message } = SESSION_OVER[await sessionOverReason(claims.sid)];
    return c.json({ message, code }, 401);
  }
  // 설정 › 보안 › 로그인된 기기의 "마지막 활동" (5분에 한 번쯤, 응답을 기다리게 하지 않음)
  if (claims.sid && found.sessionOpen === 1 && sessionTouchDue(found.sessionSeen)) waitUntil(touchSession(claims.userId, claims.sid));
  c.set('sid', claims.sid ?? null); // 지금 로그인 (로그인된 기기 목록의 "이 브라우저")
  const { user } = found;
  // 임시 비밀번호로 들어온 사람은 새 비밀번호를 정하기 전까지 내 정보 보기·비밀번호 바꾸기만 (0011, 2026-12-09).
  // 화면도 비밀번호 바꾸기 화면으로만 보내지만, 주소를 직접 쳐서 다른 API 를 쓰는 것까지 서버에서 막는다
  if (user.mustChangePassword && !mustChangeAllowed(c.req.method, c.req.path)) {
    return c.json({ message: '새 비밀번호를 먼저 정해 주세요.', code: 'MUST_CHANGE_PASSWORD' }, 403);
  }
  // 보안 등록 필수 (2026-12-18, 관리자 '정책' 스위치): 서약 + 본인 확인 수단 하나 이상이 없으면 설정 › 보안만.
  // 원래 권한은 그대로 두고 여기서만 막는다 → 등록하면 다음 요청부터 원래대로. code 로 화면이 보안 설정으로 보냄 (lib/api.js)
  let rpID = null;
  try {
    rpID = rpFromRequest(c).rpID;
  } catch {
    rpID = null; // 허락 안 된 주소면 패스키는 안 셈
  }
  const securityLocked = await isSecurityLocked(user, rpID);
  if (securityLocked && !allowedWhileLocked(c.req.method, c.req.path)) {
    return c.json({ message: '보안 설정을 먼저 마쳐 주세요. (설정 › 보안)', code: 'SECURITY_REQUIRED' }, 403);
  }
  c.set('user', { ...user, securityLocked });
  await next();
}
