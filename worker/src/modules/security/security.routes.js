import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { tooMany } from '../../lib/rateLimit.js';
import { checkCurrentPassword, WRONG_CURRENT_PASSWORD } from '../auth/recovery.service.js';
import { wrongCurrentPw } from '../users/users.routes.js';
import { OtpError, otpStatus, startOtpSetup, enableOtp, verifyOtp, disableOtp, regenerateRecoveryCodes } from './otp.service.js';
import { EmailError, emailStatus, sendEmailCode, checkEmailCode } from './email.service.js';
import { findUserById } from '../auth/auth.service.js';
import { toId } from '../../lib/validate.js';
import {
  PasskeyError,
  rpFromRequest,
  listPasskeys,
  registrationOptions,
  verifyRegistration,
  authenticationOptions,
  verifyAuthentication,
  renamePasskey,
  deletePasskey,
} from './passkey.service.js';
import { securityState, isSecurityRequired, agreePledge } from './securityGate.js';
import { SECURITY_PLEDGE } from '../../../../shared/legal.js';
import { clientIp } from '../../lib/rateLimit.js';

// 설정 › 보안 (2026-12-18) — OTP, 이메일 인증, 패스키
const router = new Hono();
router.use(requireAuth);

const body = async (c) => (await c.req.json().catch(() => ({}))) ?? {};

// 중요한 변경 전 "지금 비밀번호" 확인 — 비밀번호 바꾸기와 같은 횟수 제한(15분에 5번)을 같이 쓴다. 맞으면 null, 아니면 응답
async function needPassword(c, password) {
  const key = String(c.get('user').id);
  const wait = wrongCurrentPw.blockedFor(key);
  if (wait) return tooMany(c, wait, '비밀번호 확인');
  if (!(await checkCurrentPassword(c.get('user').id, password))) {
    wrongCurrentPw.hit(key);
    return c.json({ message: WRONG_CURRENT_PASSWORD }, 400);
  }
  wrongCurrentPw.reset(key);
  return null;
}

// OTP(또는 복구 코드) 확인 — 맞으면 null, 아니면 응답
async function needOtp(c, code) {
  const result = await verifyOtp(c.get('user').id, code);
  if (result.ok) return null;
  if (result.wait) return tooMany(c, result.wait, 'OTP 코드');
  return c.json({ message: 'OTP 코드가 맞지 않아요. 앱의 6자리나 복구 코드를 넣어 주세요.' }, 400);
}

function errorResponse(c, err) {
  if (err instanceof PasskeyError) return c.json({ message: err.message }, err.status);
  if (err instanceof EmailError) {
    if (err.status === 429 && err.wait) c.header('Retry-After', String(err.wait));
    return c.json({ message: err.message, ...(err.wait ? { wait: err.wait } : {}) }, err.status);
  }
  if (!(err instanceof OtpError)) throw err;
  if (err.status === 429) return tooMany(c, err.wait ?? 60, 'OTP 코드');
  return c.json({ message: err.message }, err.status);
}

// GET /api/security → { otp: { enabled, enabledAt, recoveryLeft }, email: { workEmail, workVerified, googleVerified, demo, … } }
router.get('/', async (c) => {
  try {
    const id = c.get('user').id;
    let rpID = null;
    try {
      rpID = rpFromRequest(c).rpID;
    } catch {
      rpID = null; // 허락 안 된 주소 — 목록만 보여 주고 "여기서 쓸 수 있음" 표시는 안 함
    }
    const [otp, email, passkeys, state, required] = await Promise.all([otpStatus(id), emailStatus(id), listPasskeys(id, rpID), securityState(id, rpID), isSecurityRequired()]);
    // gate: 보안 등록 필수 상태 (서약 · 수단 · 지금 막혀 있는지)
    const gate = { required, ok: state.ok, locked: required && !state.ok && c.get('user').role !== 'bot', pledge: { agreed: state.pledged, agreedAt: state.pledgedAt, version: SECURITY_PLEDGE.version }, factors: state.factors };
    return c.json({ otp, email, passkeys, gate });
  } catch (err) {
    return errorResponse(c, err);
  }
});

// 수단을 새로 등록하기 전에 보안 서약부터 (처음 보안 설정할 때 한 번, 서약 버전이 바뀌면 다시)
async function needPledge(c) {
  const state = await securityState(c.get('user').id);
  return state?.pledged ? null : c.json({ message: '보안 서약에 먼저 동의해 주세요.', code: 'PLEDGE_REQUIRED' }, 403);
}

// POST /api/security/pledge  { version } → { ok }  보안 서약 동의 (버전이 지금 것과 같아야)
router.post('/pledge', async (c) => {
  const b = await body(c);
  if (b.agree !== true) return c.json({ message: '서약에 동의해 주세요.' }, 400);
  if (!(await agreePledge(c.get('user').id, b.version, clientIp(c)))) return c.json({ message: '서약 내용이 바뀌었어요. 새로 고침한 뒤 다시 동의해 주세요.' }, 409);
  return c.json({ ok: true });
});

// POST /api/security/otp/setup  { currentPassword } → { secret, uri }
// 남이 잠깐 비운 내 화면에서 OTP 를 걸어 버리지 못하게 지금 비밀번호부터
router.post('/otp/setup', async (c) => {
  const b = await body(c);
  const denied = (await needPledge(c)) ?? (await needPassword(c, b.currentPassword));
  if (denied) return denied;
  try {
    return c.json(await startOtpSetup(c.get('user')));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// POST /api/security/otp/enable  { code } → { recoveryCodes: [...] }  (한 번만 보여 줌)
router.post('/otp/enable', async (c) => {
  const b = await body(c);
  try {
    return c.json(await enableOtp(c.get('user').id, b.code));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// POST /api/security/otp/disable  { currentPassword, code } → { ok: true }
router.post('/otp/disable', async (c) => {
  const b = await body(c);
  const denied = (await needPassword(c, b.currentPassword)) ?? (await needOtp(c, b.code));
  if (denied) return denied;
  await disableOtp(c.get('user').id);
  return c.json({ ok: true });
});

// POST /api/security/otp/recovery-codes  { currentPassword, code } → { recoveryCodes: [...] }  예전 코드는 모두 무효
router.post('/otp/recovery-codes', async (c) => {
  const b = await body(c);
  const denied = (await needPassword(c, b.currentPassword)) ?? (await needOtp(c, b.code));
  if (denied) return denied;
  try {
    return c.json(await regenerateRecoveryCodes(c.get('user').id));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// ── 이메일 인증 ──

// POST /api/security/email/send  { email? } → { sentTo, demo, demoCode? }
//   email 없음: 지금 회사 메일 인증 / email 있음: 그 새 주소로 바꾸기 (코드를 새 주소로, 맞히면 바뀜). 시연 모드면 보내지 않고 demoCode
router.post('/email/send', async (c) => {
  const b = await body(c);
  const noPledge = await needPledge(c);
  if (noPledge) return noPledge;
  try {
    return c.json(await sendEmailCode(c.get('user').id, 'settings', { newEmail: b.email }));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// POST /api/security/email/verify  { code } → { email: 상태, user }  (user: 회사 메일이 바뀌었을 수 있어서 화면의 내 정보도 갱신)
router.post('/email/verify', async (c) => {
  const b = await body(c);
  try {
    const id = c.get('user').id;
    await checkEmailCode(id, b.code, 'settings');
    return c.json({ email: await emailStatus(id), user: await findUserById(id) });
  } catch (err) {
    return errorResponse(c, err);
  }
});

// ── 패스키 ── (브라우저가 보낸 Origin 으로 주소를 정함 — rpFromRequest)

// POST /api/security/passkeys/register/options  { currentPassword } → 브라우저에 넘길 옵션
router.post('/passkeys/register/options', async (c) => {
  const b = await body(c);
  const denied = (await needPledge(c)) ?? (await needPassword(c, b.currentPassword));
  if (denied) return denied;
  try {
    return c.json(await registrationOptions(c.get('user'), rpFromRequest(c)));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// POST /api/security/passkeys/register/verify  { response, name? } → { passkey }
router.post('/passkeys/register/verify', async (c) => {
  const b = await body(c);
  try {
    return c.json({ passkey: await verifyRegistration(c.get('user'), rpFromRequest(c), b.response, b.name) });
  } catch (err) {
    return errorResponse(c, err);
  }
});

// POST /api/security/passkeys/test/options → 옵션 / POST …/test/verify { response } → { ok, passkey }  설정에서 "이 기기로 확인해 보기"
router.post('/passkeys/test/options', async (c) => {
  try {
    return c.json(await authenticationOptions(c.get('user').id, rpFromRequest(c), 'settings'));
  } catch (err) {
    return errorResponse(c, err);
  }
});
router.post('/passkeys/test/verify', async (c) => {
  const b = await body(c);
  try {
    return c.json(await verifyAuthentication(c.get('user').id, rpFromRequest(c), b.response, 'settings'));
  } catch (err) {
    return errorResponse(c, err);
  }
});

// PATCH /api/security/passkeys/:id  { name } → { ok }
router.patch('/passkeys/:id', async (c) => {
  const id = toId(c.req.param('id'));
  if (!id) return c.json({ message: '없는 패스키예요.' }, 404);
  const b = await body(c);
  try {
    await renamePasskey(c.get('user').id, id, b.name);
    return c.json({ ok: true });
  } catch (err) {
    return errorResponse(c, err);
  }
});

// DELETE /api/security/passkeys/:id  { currentPassword } → { ok }  (지우면 그 기기로는 더 확인 못 함 → 지금 비밀번호 확인)
router.delete('/passkeys/:id', async (c) => {
  const id = toId(c.req.param('id'));
  if (!id) return c.json({ message: '없는 패스키예요.' }, 404);
  const b = await body(c);
  const denied = await needPassword(c, b.currentPassword);
  if (denied) return denied;
  try {
    await deletePasskey(c.get('user').id, id);
    return c.json({ ok: true });
  } catch (err) {
    return errorResponse(c, err);
  }
});

export default router;
