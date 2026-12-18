import { Hono } from 'hono';
import { createUser, checkLogin, signToken, verifyToken, findUserById } from './auth.service.js';
import {
  TRUST_PER_KIND,
  signTicket,
  readTicket,
  loginMethods,
  claimTrust,
  touchTrust,
  rememberBrowser,
  listTrust,
  revokeTrust,
  revokeAllTrust,
} from './trust.service.js';
// 2차 인증 확인 함수: 설정 › 보안(다른 팀원 담당)에서 'device' 용도로 열어 둔 것을 그대로 부름
import { verifyOtp } from '../security/otp.service.js';
import { EmailError, sendEmailCode, checkEmailCode, maskEmail } from '../security/email.service.js';
import { PasskeyError, rpFromRequest, authenticationOptions, verifyAuthentication } from '../security/passkey.service.js';
import { startSession, endSession, endAllSessions, listOpenSessions, openSessionSid, linkSessionTrust, recordLoginFailure } from './session.service.js';
import { liveSessionIds } from '../../realtime/io.js';
import { waitUntil } from '../../env.js';
import { getIo } from '../../realtime/io.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { checkProfile, cleanContact, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';
import { createLimiter, tooMany, clientIp } from '../../lib/rateLimit.js';
import { cancelResetRequestOnLogin, emailTakenMessage, emailDuplicateMessage, findUsername, requestPasswordReset } from './recovery.service.js';
import { recordConsents, removeJustCreatedUser } from './consent.service.js';
import { createSignupRequest, pendingLogin, SignupRequestError } from './signupRequest.service.js';
import { isBootstrap } from '../../tenant/route.js';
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

// 새로 입사해 가입한 사람은 부서 없음으로 (2026-12-18) → "신규 입사자 안내" 방에 자동으로 들어감 (rooms/onboarding.service.js).
// 실제 부서는 관리자가 조직도에서 정한다. 예전에는 가입 화면에서 부서를 골랐음

// POST /api/auth/signup  { username, password, nickname, workEmail, officePhone, googleEmail?, mobilePhone?,
//                         agreements: { terms, privacy }, consentVersions: { terms, privacy } }
//   → 202 { pending: true, nickname }   보통 가입: 가입 "요청"만 쌓임. 최종 관리자가 승인해야 계정이 생김 (2026-12-18 포너, signupRequest.service.js)
//   → 201 { token, user }               새 회사의 첫 사람(최종 관리자): 바로 계정 + 로그인 (index.js 회사 만들기 → Realtime.bootstrapOwner 만 이 길로)
// 필수 동의가 빠지면 400, 화면이 보던 약관 버전이 지금과 다르면 409 (2026-12-15)
router.post('/signup', async (c) => {
  const ip = clientIp(c);
  const wait = signupPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '회원가입');
  signupPerIp.hit(ip);

  const b = await body(c);
  delete b.department; // 가입 화면에서 고르지 않음 — 부서 없음으로 가입 (예전 화면이 보내도 무시)
  const error = validateSignup(b ?? {});
  if (error) return c.json({ message: error }, 400);
  const consent = consentError(b.agreements, b.consentVersions);
  if (consent) return c.json({ message: consent.message }, consent.status);
  const contact = cleanContact({ workEmail: b.workEmail, googleEmail: b.googleEmail ?? '', officePhone: b.officePhone, mobilePhone: b.mobilePhone ?? '' });
  // 회사 메일·구글 메일은 사람마다 달라야 함 (0011)
  // 가입 승인 (2026-12-18 포너): 보통 가입은 요청으로만 받는다.
  // bootstrap 표시는 입구(index.js)가 회사 만들기 때만 붙이고, 화면이 보낸 X-TT-* 머리글은 입구가 지우므로 꾸며 낼 수 없다 (tenant/route.js)
  if (!isBootstrap(c.req.raw)) {
    try {
      await createSignupRequest({
        username: b.username,
        password: b.password,
        nickname: b.nickname.trim(),
        contact,
        agreements: b.agreements,
        ip: ip === 'local' ? null : ip,
        userAgent: c.req.header('User-Agent'),
      });
    } catch (err) {
      if (err instanceof SignupRequestError) return c.json({ message: err.message, code: err.code }, err.status);
      throw err;
    }
    return c.json({ pending: true, nickname: b.nickname.trim() }, 202);
  }
  const taken = await emailTakenMessage(contact);
  if (taken) return c.json({ message: taken }, 409);
  try {
    const user = await createUser({
      username: b.username,
      password: b.password,
      nickname: b.nickname.trim(),
      department: null,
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
// 로그인 하나를 새로 열고(login_logs 한 줄) 그 세션 값을 토큰에 넣는다 (0029, 2026-12-18).
//   한 계정 PC 1대 · 모바일 1대: 같은 종류의 예전 로그인은 startSession 이 'replaced' 로 끝냄 (account:session-ended). 다른 종류는 그대로
async function issueLogin(c, user, { remember = false, trustedId = null } = {}) {
  const sid = await startSession(user.id, { ip: clientIp(c), userAgent: c.req.header('User-Agent'), remember, trustedId });
  return signToken(user, sid, { remember });
}

// 로그인 끝내기 (비밀번호만 · 기억된 브라우저 · 2차 인증 통과 — 세 길이 모두 여기로)
// 비밀번호 찾기 요청을 해 둔 사람이 로그인에 성공했으면 그 요청은 취소 (관리자 목록에서 빠짐).
// 취소에 실패해도 로그인은 그대로 되게 (요청이 목록에 남을 뿐)
async function finishLogin(c, user, { remember, trustedId = null }) {
  await cancelResetRequestOnLogin(user.id).catch((err) => console.error('비밀번호 찾기 요청 취소 실패', err));
  return { token: await issueLogin(c, user, { remember, trustedId }), user };
}

// 지금 주소(패스키용). 허락 안 된 주소면 null → 패스키는 수단에서 빠짐
function rpOrNull(c) {
  try {
    return rpFromRequest(c);
  } catch {
    return null;
  }
}

// POST /api/auth/login  { username, password, remember?, trustToken? }
//   → { token, user }                                       바로 로그인 (수단 없음 · 기억된 브라우저)
//   → { twoFactor: { ticket, methods, emailTo? } }           2차 인증이 필요 (2026-12-18) — 화면이 수단을 골라 /2fa/verify 로
//   remember: "로그인 유지" 체크 (2026-12-17) → 토큰 30일 + 브라우저를 닫아도 유지 (signToken 설명). 2차 인증 표에 담아 뒀다가 통과하면 적용
//   trustToken: 이 브라우저가 기억해 둔 기억표 (trust.service). 맞으면 2차 인증을 건너뜀
router.post('/login', async (c) => {
  const { username, password, remember, trustToken } = (await body(c)) ?? {};
  const ip = clientIp(c);
  const userKey = `${ip}|${String(username ?? '').toLowerCase()}`;
  const wait = Math.max(loginPerUser.blockedFor(userKey), loginPerIp.blockedFor(ip));
  if (wait) return tooMany(c, wait, '로그인');

  const user = await checkLogin(String(username ?? ''), String(password ?? ''));
  // 가입 승인을 기다리는 사람 (2026-12-18 포너): 아이디 · 비밀번호가 요청과 맞으면 틀렸다고 하지 않고 기다리라고 안내.
  // 비밀번호까지 맞아야 하므로 남의 아이디만 넣어서는 요청이 있는지 알 수 없다. 맞힌 것이니 틀린 횟수에도 넣지 않음
  if (!user && (await pendingLogin(username, password))) {
    return c.json({ message: '가입 승인을 기다리는 중이에요. 최종 관리자가 승인하면 로그인할 수 있어요.', code: 'SIGNUP_PENDING' }, 403);
  }
  if (!user) {
    loginPerUser.hit(userKey);
    loginPerIp.hit(ip);
    // 실패 기록은 답을 보낸 뒤에 (있는 아이디인지에 따라 답이 늦어지지 않게)
    waitUntil(recordLoginFailure({ username, ip, locked: Boolean(loginPerUser.blockedFor(userKey) || loginPerIp.blockedFor(ip)) }));
    return c.json({ message: '아이디 또는 비밀번호가 틀려요.' }, 401);
  }
  loginPerUser.reset(userKey);
  const keep = remember === true;

  // 2차 인증 (2026-12-18): 본인 확인 수단을 하나라도 등록한 사람은 → 기억된 브라우저가 아니면 한 번 더 확인
  // 등록한 게 없으면 예전처럼 바로 로그인 (보안 등록 필수가 켜져 있으면 들어가서 설정 › 보안으로 잠김)
  const methods = await loginMethods(user.id, rpOrNull(c)?.rpID ?? null);
  // 기억된 브라우저면 그 번호 (수단이 없어도 확인해서 기기 관리에서 같은 기기로 묶음)
  const trustedId = await claimTrust(user.id, trustToken, { userAgent: c.req.header('User-Agent') ?? '' });
  if (methods.length && !trustedId) {
    const emailTo = methods.includes('email') ? maskEmail(user.workEmail ?? '') : null; // "na**@company.com 으로 보내요" 안내용
    return c.json({ twoFactor: { ticket: await signTicket(user.id, { remember: keep }), methods, emailTo } });
  }
  return c.json(await finishLogin(c, user, { remember: keep, trustedId }));
});

// ── 로그인 2차 인증 (2026-12-18, 부팀장 기기 인증) ──
// 아직 로그인 전이라 requireAuth 대신 2차 인증 표(ticket)로 누구인지 안다 (5분, trust.service)
// 확인 함수 · 틀린 횟수 제한은 설정 › 보안에서 만든 것을 'device' 용도로 그대로 씀
//   이메일: 10분 코드 · 5번 틀리면 끝 · 다시 보내기 1분 뒤 / OTP: 한 사람 15분에 5번 / 패스키: 도전 값 5분 · 한 번만
// 그 위에 같은 곳(IP)에서 15분에 30번까지 (표를 여러 장 받아 두드리는 것 막기)
const twoFactorPerIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 30 });

// 표 확인 + 횟수 제한. 통과하면 { userId, remember }, 아니면 응답
async function needTicket(c, ticket) {
  const ip = clientIp(c);
  const wait = twoFactorPerIp.blockedFor(ip);
  if (wait) return { denied: tooMany(c, wait, '2차 인증') };
  twoFactorPerIp.hit(ip);
  const t = await readTicket(ticket);
  if (!t) return { denied: c.json({ message: '확인 시간이 지났어요. 처음부터 다시 로그인해 주세요.', code: 'TICKET_EXPIRED' }, 401) };
  return t;
}

// 확인 함수들이 던지는 오류 → 응답 (메시지는 각 함수가 정한 그대로)
function factorError(c, err) {
  if (err instanceof EmailError || err instanceof PasskeyError) {
    if (err.status === 429 && err.wait) c.header('Retry-After', String(err.wait));
    return c.json({ message: err.message, ...(err.wait ? { wait: err.wait } : {}) }, err.status);
  }
  throw err;
}

// POST /api/auth/2fa/email  { ticket } → { sentTo, demo, demoCode? }  인증된 회사 메일로 6자리 코드 (시연 모드면 화면에 코드)
router.post('/2fa/email', async (c) => {
  const b = (await body(c)) ?? {};
  const t = await needTicket(c, b.ticket);
  if (t.denied) return t.denied;
  try {
    return c.json(await sendEmailCode(t.userId, 'device'));
  } catch (err) {
    return factorError(c, err);
  }
});

// POST /api/auth/2fa/passkey  { ticket } → 브라우저에 넘길 옵션 (navigator.credentials.get)
router.post('/2fa/passkey', async (c) => {
  const b = (await body(c)) ?? {};
  const t = await needTicket(c, b.ticket);
  if (t.denied) return t.denied;
  const rp = rpOrNull(c);
  if (!rp) return c.json({ message: '이 주소에서는 패스키를 쓸 수 없어요.' }, 400);
  try {
    return c.json(await authenticationOptions(t.userId, rp, 'device'));
  } catch (err) {
    return factorError(c, err);
  }
});

// POST /api/auth/2fa/verify  { ticket, method: 'email'|'otp'|'passkey', code?, response? }
//   → { token, user, trustToken }   통과하면 이 기기가 인증된 기기 (기억표를 항상 같이 줌, 화면이 저장 — 2026-12-18)
router.post('/2fa/verify', async (c) => {
  const b = (await body(c)) ?? {};
  const t = await needTicket(c, b.ticket);
  if (t.denied) return t.denied;
  // 등록하지 않은 수단으로는 확인 못 함 (예: OTP 를 끈 뒤 예전 화면에서 OTP 를 고름)
  const rp = rpOrNull(c);
  if (!(await loginMethods(t.userId, rp?.rpID ?? null)).includes(b.method)) return c.json({ message: '이 방법으로는 확인할 수 없어요. 다른 방법을 골라 주세요.' }, 400);

  try {
    if (b.method === 'otp') {
      const r = await verifyOtp(t.userId, b.code);
      if (!r.ok) return r.wait ? tooMany(c, r.wait, 'OTP 코드') : c.json({ message: 'OTP 코드가 맞지 않아요. 앱의 6자리나 복구 코드를 넣어 주세요.' }, 400);
    } else if (b.method === 'email') {
      await checkEmailCode(t.userId, b.code, 'device'); // 틀리면 EmailError (남은 횟수 안내)
    } else {
      await verifyAuthentication(t.userId, rp, b.response, 'device'); // 틀리면 PasskeyError
    }
  } catch (err) {
    return factorError(c, err);
  }

  const user = await findUserById(t.userId);
  if (!user) return c.json({ message: '처음부터 다시 로그인해 주세요.', code: 'TICKET_EXPIRED' }, 401);
  // 인증된 기기로 기억 (2026-12-18: 체크 없이 항상 — 기기가 바뀌면 다시 물어봄, 같은 종류 예전 기기는 풀림).
  // 실패해도(표가 아직 없는 등) 로그인은 그대로 — 다음에 다시 물어볼 뿐. 로그인보다 먼저 만들어 그 번호를 로그인 기록에 남김 (기기 관리)
  const trust = await rememberBrowser(user.id, { userAgent: c.req.header('User-Agent') ?? '', ip: clientIp(c) }).catch((err) => {
    console.error('[trust] 브라우저 기억 실패', err);
    return null;
  });
  const done = await finishLogin(c, user, { remember: t.remember, trustedId: trust?.id ?? null });
  return c.json({ ...done, ...(trust ? { trustToken: trust.token } : {}) });
});

// ── 기억된 브라우저 (본인) ──
// 화면은 기억표를 헤더 X-Trust-Token 으로 보냄 → 목록에서 "지금 쓰는 브라우저" 를 표시하고, touch 에 씀

// POST /api/auth/trust/touch → { valid }  화면을 쓰는 동안 하루 한 번쯤 "아직 쓰는 중" (마지막 사용 · 이 로그인과 같은 기기로 묶기)
//   valid: false 면 이미 풀린 인증(새 기기 · 비밀번호 변경 · 관리자 해제) → 화면이 기억표를 지움
router.post('/trust/touch', requireAuth, async (c) => {
  const me = c.get('user');
  const trustedId = await touchTrust(me.id, c.req.header('X-Trust-Token') ?? '');
  if (trustedId && c.get('sid')) await linkSessionTrust(me.id, c.get('sid'), trustedId); // 이 로그인과 기억을 같은 기기로
  return c.json({ valid: Boolean(trustedId) });
});

// GET /api/auth/trusted-browsers → { browsers: [{ id, kind, device, ip, createdAt, lastUsedAt, expiresAt, current }], perKind }  (kind: pc · mobile)
router.get('/trusted-browsers', requireAuth, async (c) =>
  c.json({ browsers: await listTrust(c.get('user').id, c.req.header('X-Trust-Token') ?? null), perKind: TRUST_PER_KIND }),
);

// DELETE /api/auth/trusted-browsers/:id → { ok }  하나 해제 (다음 로그인 때 그 브라우저에서 다시 2차 인증)
router.delete('/trusted-browsers/:id{[0-9]+}', requireAuth, async (c) => {
  if (!(await revokeTrust(c.get('user').id, Number(c.req.param('id'))))) return c.json({ message: '이미 해제된 브라우저예요.' }, 404);
  return c.json({ ok: true });
});

// DELETE /api/auth/trusted-browsers → { removed }  전부 해제
router.delete('/trusted-browsers', requireAuth, async (c) => c.json({ removed: await revokeAllTrust(c.get('user').id) }));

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

// ── 설정 › 보안 › 로그인된 기기 (2026-12-18, 중복 로그인 허용) ──
// GET    /api/auth/sessions        → { sessions: [{ id, device, ip, createdAt, lastSeenAt, keep, current, online }] }
// DELETE /api/auth/sessions/:id    → { ok } 그 기기 · 브라우저 로그아웃 (지금 이 브라우저는 로그아웃 버튼으로)
// DELETE /api/auth/sessions        → { ended } 이 브라우저만 남기고 모두 로그아웃
// 끊긴 화면에는 바로 "다른 기기에서 이 로그인을 끝냈어요" (account:session-ended reason revoked). 기억된 브라우저(2차 인증 건너뛰기)는 따로 (아래 trusted-browsers)
router.get('/sessions', requireAuth, async (c) => {
  const me = c.get('user');
  const live = await liveSessionIds(me.id).catch(() => []);
  return c.json({ sessions: await listOpenSessions(me.id, { currentSid: c.get('sid'), liveSids: new Set(live) }) });
});
router.delete('/sessions/:id{[0-9]+}', requireAuth, async (c) => {
  const me = c.get('user');
  const sid = await openSessionSid(me.id, Number(c.req.param('id')));
  if (!sid) return c.json({ message: '이미 끝난 로그인이에요.' }, 404);
  if (sid === c.get('sid')) return c.json({ message: '지금 이 브라우저는 로그아웃 버튼으로 로그아웃해 주세요.' }, 400);
  await endSession(me.id, sid, 'revoked');
  return c.json({ ok: true });
});
router.delete('/sessions', requireAuth, async (c) => {
  const me = c.get('user');
  return c.json({ ended: await endAllSessions(me.id, 'revoked', { except: c.get('sid') }) });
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
