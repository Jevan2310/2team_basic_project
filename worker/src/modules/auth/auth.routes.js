import { Hono } from 'hono';
import { createUser, checkLogin, signToken, verifyToken } from './auth.service.js';
import { startSession, endSession, recordLoginFailure } from './session.service.js';
import { waitUntil, getEnv } from '../../env.js';
import { pool } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { checkProfile, cleanContact, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';
import { createLimiter, tooMany, clientIp } from '../../lib/rateLimit.js';
import { cancelResetRequestOnLogin, emailTakenMessage, emailDuplicateMessage, findUsername, requestPasswordReset } from './recovery.service.js';
import { recordConsents, removeJustCreatedUser } from './consent.service.js';
// 비밀번호 규칙 · 가입 동의 항목은 화면과 같은 파일을 쓴다 (2026-12-15, 저장소 맨 위 shared/)
import { passwordError } from '../../../../shared/passwordPolicy.js';
import { consentError } from '../../../../shared/legal.js';

// 로그인 시도 제한: 같은 곳+같은 아이디 15분에 10번, 같은 곳 전체 15분에 50번 틀리면 막음 / 회원가입 1시간에 20번
const loginPerUser = createLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
const loginPerIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 50 });
const signupPerIp = createLimiter({ windowMs: 60 * 60 * 1000, max: 20 });
// 아이디 찾기·비밀번호 찾기 요청: 같은 곳에서 15분에 10번 (남의 메일을 하나씩 넣어 보는 것 막기)
const recoverPerIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

const router = new Hono();
const USERNAME_RULE = /^[a-z0-9_]{4,20}$/;

function validateSignup({ username, password, nickname, department, workEmail, googleEmail, officePhone, mobilePhone }) {
  if (!USERNAME_RULE.test(username ?? '')) return '아이디는 영어 소문자·숫자·_ 4~20자예요.';
  // 새 비밀번호 규칙 (8~20자, 2가지 이상, 공백 · 아이디 · 3자 연속·반복 금지 — shared/passwordPolicy.js). 로그인은 이 규칙을 보지 않음
  const pwError = passwordError(password, { username });
  if (pwError) return pwError;
  return checkProfile({ nickname, department, workEmail, googleEmail, officePhone, mobilePhone });
}

const body = (c) => c.req.json().catch(() => ({}));

// 새로 입사해 가입한 사람은 모두 인사팀으로 (2026-12-18) → 첫 접속 때 인사팀 부서방에 자동으로 들어가 안내를 받음.
// 실제 부서는 관리자가 조직도에서 옮긴다. 인사팀이 없어진 회사면 부서 없음으로
// (NEW_HIRE_DEPARTMENT 로 바꿀 수 있음, 빈 값이면 예전처럼 부서 없음)
async function newHireDepartment() {
  const name = (getEnv().NEW_HIRE_DEPARTMENT ?? '인사팀').trim();
  if (!name) return null;
  const [[row]] = await pool.query('SELECT name FROM departments WHERE name = ?', [name]);
  return row?.name ?? null;
}

// POST /api/auth/signup  { username, password, nickname, workEmail, officePhone, googleEmail?, mobilePhone?,
//                         agreements: { terms, privacy }, consentVersions: { terms, privacy } } → 201 { token, user }
// 필수 동의가 빠지면 400, 화면이 보던 약관 버전이 지금과 다르면 409 (2026-12-15)
router.post('/signup', async (c) => {
  const ip = clientIp(c);
  const wait = signupPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '회원가입');
  signupPerIp.hit(ip);

  const b = await body(c);
  delete b.department; // 가입 화면에서 고르지 않음 — 서버가 인사팀으로 정함 (예전 화면이 보내도 무시)
  const error = validateSignup(b ?? {});
  if (error) return c.json({ message: error }, 400);
  const consent = consentError(b.agreements, b.consentVersions);
  if (consent) return c.json({ message: consent.message }, consent.status);
  const contact = cleanContact({ workEmail: b.workEmail, googleEmail: b.googleEmail ?? '', officePhone: b.officePhone, mobilePhone: b.mobilePhone ?? '' });
  // 회사 메일·구글 메일은 사람마다 달라야 함 (0011)
  const taken = await emailTakenMessage(contact);
  if (taken) return c.json({ message: taken }, 409);
  try {
    const user = await createUser({
      username: b.username,
      password: b.password,
      nickname: b.nickname.trim(),
      department: await newHireDepartment(),
      contact,
    });
    // 동의 기록 (항목별 · 버전 · 시각 · IP). 실패하면 방금 만든 계정을 지워서 "동의 기록 없는 계정"이 남지 않게
    try {
      await recordConsents(user.id, b.agreements, ip === 'local' ? null : ip);
    } catch (consentErr) {
      await removeJustCreatedUser(user.id).catch((e) => console.error('동의 저장 실패 후 계정 지우기 실패', e));
      throw consentErr;
    }
    return c.json({ token: await issueLogin(c, user), user }, 201);
  } catch (err) {
    const dupEmail = emailDuplicateMessage(err); // 같은 순간 같은 메일로 두 명이 가입한 경우
    if (dupEmail) return c.json({ message: dupEmail }, 409);
    if (err.code === 'ER_DUP_ENTRY') return c.json({ message: '이미 쓰는 아이디예요.' }, 409);
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    throw err;
  }
});

// 로그인 성공 처리 (회원가입 직후 자동 로그인도 같음) → 토큰
// 중복 로그인 막기 (0015, 2026-12-11): 세션 값을 새로 만들어 저장하고 토큰에 넣는다 → 다른 곳의 예전 토큰은 그 순간부터 401.
// 그리고 그 사람의 소켓들에 account:session-replaced { sid } 를 보내서, 다른 곳에 열려 있는 화면이 다음 요청을 기다리지 않고 바로 로그아웃되게.
//   (실시간 서버는 이 이벤트를 받으면 sid 가 다른 소켓을 끊는다 — Realtime.broadcast. 방금 로그인한 쪽은 sid 가 같아서 무시)
async function issueLogin(c, user, { remember = false } = {}) {
  const sid = await startSession(user.id, { ip: clientIp(c), userAgent: c.req.header('User-Agent'), remember }); // 로그인 기록도 같이 남김 (0020)
  getIo().to(`user:${user.id}`).emit('account:session-replaced', { sid });
  return signToken(user, sid, { remember });
}

// POST /api/auth/login  { username, password, remember? } → { token, user }
//   remember: "로그인 유지" 체크 (2026-12-17) → 토큰 30일 + 브라우저를 닫아도 유지 (signToken 설명)
router.post('/login', async (c) => {
  const { username, password, remember } = (await body(c)) ?? {};
  const ip = clientIp(c);
  const userKey = `${ip}|${String(username ?? '').toLowerCase()}`;
  const wait = Math.max(loginPerUser.blockedFor(userKey), loginPerIp.blockedFor(ip));
  if (wait) return tooMany(c, wait, '로그인');

  const user = await checkLogin(String(username ?? ''), String(password ?? ''));
  if (!user) {
    loginPerUser.hit(userKey);
    loginPerIp.hit(ip);
    // 실패 기록은 답을 보낸 뒤에 (있는 아이디인지에 따라 답이 늦어지지 않게)
    waitUntil(recordLoginFailure({ username, ip, locked: Boolean(loginPerUser.blockedFor(userKey) || loginPerIp.blockedFor(ip)) }));
    return c.json({ message: '아이디 또는 비밀번호가 틀려요.' }, 401);
  }
  loginPerUser.reset(userKey);
  // 비밀번호 찾기 요청을 해 둔 사람이 로그인에 성공했으면 그 요청은 취소 (관리자 목록에서 빠짐).
  // 취소에 실패해도 로그인은 그대로 되게 (요청이 목록에 남을 뿐)
  await cancelResetRequestOnLogin(user.id).catch((err) => console.error('비밀번호 찾기 요청 취소 실패', err));
  return c.json({ token: await issueLogin(c, user, { remember: remember === true }), user });
});

// POST /api/auth/logout  { reason?: 'logout' | 'idle' | 'closed' } → { ok: true }  (2026-12-17)
// 서버에서도 이 세션을 끝낸다 → 복사해 둔 토큰이 있어도 더는 못 씀 + 관리자 페이지의 접속 상태가 맞게.
// requireAuth 를 안 쓰는 이유: 화면은 이미 로그아웃했으니 토큰이 틀렸거나 벌써 끝난 세션이어도 그냥 ok (임시 비밀번호 상태에서도 되게)
router.post('/logout', async (c) => {
  const { reason } = (await body(c)) ?? {};
  let claims;
  try {
    claims = await verifyToken((c.req.header('Authorization') ?? '').replace(/^Bearer /, ''));
  } catch {
    return c.json({ ok: true });
  }
  await endSession(claims.userId, claims.sid, ['idle', 'closed'].includes(reason) ? reason : 'logout');
  return c.json({ ok: true });
});

// 아이디 찾기·비밀번호 찾기 공통: 횟수 제한 (맞든 틀리든 한 번으로 셈)
function recoverLimited(c, what) {
  const ip = clientIp(c);
  const wait = recoverPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, what);
  recoverPerIp.hit(ip);
  return null;
}
const filled = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= 254;

// POST /api/auth/find-id  { nickname, workEmail } → { username: 'te**1' } (가려진 아이디) | 404
// 이름 + 회사 메일이 둘 다 맞는 계정의 아이디를 일부 가려서 알려 준다 (메일 발송 없이 화면에 바로)
router.post('/find-id', async (c) => {
  const limited = recoverLimited(c, '아이디 찾기');
  if (limited) return limited;
  const { nickname, workEmail } = (await body(c)) ?? {};
  if (!filled(nickname) || !filled(workEmail)) return c.json({ message: '이름과 회사 메일을 넣어 주세요.' }, 400);
  const username = await findUsername({ nickname, workEmail });
  if (!username) return c.json({ message: '이름과 회사 메일이 맞는 계정이 없어요.' }, 404);
  return c.json({ username });
});

// POST /api/auth/password-reset  { username, workEmail } → { ok: true } | 404
// 비밀번호 찾기 요청 → 관리자가 임시 비밀번호를 만들어 직접 전해 준다 (recovery.service.js 맨 위 설명)
router.post('/password-reset', async (c) => {
  const limited = recoverLimited(c, '비밀번호 찾기');
  if (limited) return limited;
  const { username, workEmail } = (await body(c)) ?? {};
  if (!filled(username) || !filled(workEmail)) return c.json({ message: '아이디와 회사 메일을 넣어 주세요.' }, 400);
  if (!(await requestPasswordReset({ username, workEmail }))) return c.json({ message: '아이디와 회사 메일이 맞는 계정이 없어요.' }, 404);
  return c.json({ ok: true });
});

// GET /api/auth/me → { user }
router.get('/me', requireAuth, (c) => c.json({ user: c.get('user') }));

export default router;
