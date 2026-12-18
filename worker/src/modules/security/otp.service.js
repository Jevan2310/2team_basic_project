// 개인 OTP (2026-12-18, 설정 › 보안) — 0021_personal_security.sql
//
// 켜는 순서
//   ① startOtpSetup  : 비밀 값을 만들어 잠가서 저장 ("등록 중") → 화면에 QR(otpauth 주소) + 직접 입력용 글자
//   ② enableOtp      : 앱에 뜬 6자리가 맞으면 켜고, 복구 코드 10개를 한 번만 돌려줌
// 켠 뒤
//   verifyOtp        : 6자리 또는 복구 코드 확인 — 끄기 · 복구 코드 다시 만들기, 그리고 **기기 인증(부팀장 담당)에서 부르는 함수**
//   disableOtp / regenerateRecoveryCodes
//
// 지키는 것
//   - 비밀 값은 lockText(AES-GCM)로 잠가서 저장 (열쇠 config.otpKey)
//   - 복구 코드는 HMAC 해시만 저장, 한 번 쓰면 used_at
//   - 같은 6자리 두 번 금지 (otp_last_step) — 조건부 UPDATE 로 동시에 두 번 들어와도 하나만 통과
//   - 틀린 횟수: 한 사람당 15분에 5번 (어디서 부르든 같이 셈)
import { pool, batch, NOW } from '../../lib/db.js';
import { config } from '../../env.js';
import { lockText, unlockText, hmacHex } from '../../lib/crypto.js';
import { createLimiter } from '../../lib/rateLimit.js';
import { newSecret, matchStep, otpauthUri, base32Encode } from './totp.js';

const LOCK_LABEL = 'otp-secret';
export const RECOVERY_COUNT = 10;

const wrongCode = createLimiter({ windowMs: 15 * 60 * 1000, max: 5 });

export class OtpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ── 복구 코드 ── 'ABCDE-FGHIJ' (Base32 10자 = 50비트). 넣을 때는 대소문자 · 빈칸 · '-' 상관없이
const normalizeRecovery = (code) => String(code ?? '').toUpperCase().replace(/[\s-]/g, '');
const isRecoveryShape = (clean) => /^[A-Z2-7]{10}$/.test(clean);
const recoveryHash = (clean) => hmacHex(config.otpKey, `otp-recovery:${clean}`);

function newRecoveryCodes() {
  return Array.from({ length: RECOVERY_COUNT }, () => {
    const s = base32Encode(crypto.getRandomValues(new Uint8Array(7))).slice(0, 10);
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

async function recoveryInserts(userId, codes) {
  const hashes = await Promise.all(codes.map((c) => recoveryHash(normalizeRecovery(c))));
  return [
    ['DELETE FROM otp_recovery_codes WHERE user_id = ?', [userId]],
    ['INSERT INTO otp_recovery_codes (user_id, code_hash) VALUES ?', [hashes.map((h) => [userId, h])]],
  ];
}

async function readOtp(userId) {
  const [rows] = await pool.query(
    'SELECT otp_secret AS secret, otp_enabled_at AS enabledAt, otp_last_step AS lastStep FROM users WHERE id = ?',
    [userId],
  );
  return rows[0] ?? null;
}

// ── 상태 ── 설정 화면용
export async function otpStatus(userId) {
  const row = await readOtp(userId);
  if (!row) throw new OtpError(404, '사용자를 찾을 수 없어요.');
  const [[left]] = await pool.query('SELECT COUNT(*) AS n FROM otp_recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]);
  return { enabled: Boolean(row.enabledAt), enabledAt: row.enabledAt ?? null, recoveryLeft: row.enabledAt ? Number(left.n) : 0 };
}

// 켜져 있는지만 (기기 인증에서 "이 사람이 쓸 수 있는 수단" 고를 때)
export async function isOtpEnabled(userId) {
  const row = await readOtp(userId);
  return Boolean(row?.enabledAt);
}

// ── ① 등록 시작 ── 이미 켜져 있으면 409 (끄고 다시). 등록 중이던 비밀 값은 새것으로 바꿈
export async function startOtpSetup(user) {
  const row = await readOtp(user.id);
  if (!row) throw new OtpError(404, '사용자를 찾을 수 없어요.');
  if (row.enabledAt) throw new OtpError(409, 'OTP가 이미 켜져 있어요. 다시 등록하려면 먼저 꺼 주세요.');
  const secret = newSecret();
  await pool.query('UPDATE users SET otp_secret = ?, otp_last_step = NULL WHERE id = ? AND otp_enabled_at IS NULL', [
    await lockText(secret, config.otpKey, LOCK_LABEL),
    user.id,
  ]);
  return { secret, uri: otpauthUri({ secret, account: user.username, issuer: config.otpIssuer }) };
}

// ── ② 켜기 ── 앱의 6자리 확인 → 켜고 복구 코드 돌려줌
export async function enableOtp(userId, code) {
  const wait = wrongCode.blockedFor(String(userId));
  if (wait) throw Object.assign(new OtpError(429, '코드를 너무 많이 틀렸어요.'), { wait });
  const row = await readOtp(userId);
  if (!row) throw new OtpError(404, '사용자를 찾을 수 없어요.');
  if (row.enabledAt) throw new OtpError(409, 'OTP가 이미 켜져 있어요.');
  const secret = row.secret ? await unlockText(row.secret, config.otpKey, LOCK_LABEL) : null;
  if (!secret) throw new OtpError(400, '등록을 처음부터 다시 해 주세요.');
  const step = await matchStep(secret, code);
  if (step == null) {
    wrongCode.hit(String(userId));
    throw new OtpError(400, '코드가 맞지 않아요. 앱에 지금 보이는 6자리를 넣어 주세요.');
  }
  wrongCode.reset(String(userId));
  const codes = newRecoveryCodes();
  const results = await batch([
    [`UPDATE users SET otp_enabled_at = ${NOW}, otp_last_step = ? WHERE id = ? AND otp_enabled_at IS NULL AND otp_secret = ?`, [step, userId, row.secret]],
    ...(await recoveryInserts(userId, codes)),
  ]);
  // 그사이 다른 탭에서 켰거나 등록을 다시 시작했으면 (비밀 값이 바뀜) → 이번 것은 무효
  if (!results[0].meta.changes) {
    throw new OtpError(409, '그사이 OTP 설정이 바뀌었어요. 새로 고침한 뒤 다시 해 주세요.');
  }
  return { recoveryCodes: codes };
}

// ── 확인 ── 6자리 또는 복구 코드. 반환 { ok, via: 'otp' | 'recovery', recoveryLeft? } / 틀리면 { ok: false, wait? }
// ※ 기기 인증(부팀장)에서 이 함수를 그대로 부르면 된다. 횟수 제한도 여기서 같이 센다
export async function verifyOtp(userId, code) {
  const key = String(userId);
  const wait = wrongCode.blockedFor(key);
  if (wait) return { ok: false, wait };
  const fail = () => {
    wrongCode.hit(key);
    return { ok: false, wait: wrongCode.blockedFor(key) || 0 };
  };
  const row = await readOtp(userId);
  if (!row?.enabledAt || !row.secret) return { ok: false, wait: 0 };

  const recovery = normalizeRecovery(code);
  if (isRecoveryShape(recovery)) {
    const [r] = await pool.query(`UPDATE otp_recovery_codes SET used_at = ${NOW} WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`, [
      userId,
      await recoveryHash(recovery),
    ]);
    if (!r.affectedRows) return fail();
    wrongCode.reset(key);
    const [[left]] = await pool.query('SELECT COUNT(*) AS n FROM otp_recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]);
    return { ok: true, via: 'recovery', recoveryLeft: Number(left.n) };
  }

  const secret = await unlockText(row.secret, config.otpKey, LOCK_LABEL);
  if (!secret) return fail(); // 열쇠가 바뀐 경우 — 다시 등록해야 함
  const step = await matchStep(secret, code, { afterStep: row.lastStep });
  if (step == null) return fail();
  // 같은 칸을 동시에 두 번 넣어도 하나만 통과
  const [r] = await pool.query('UPDATE users SET otp_last_step = ? WHERE id = ? AND (otp_last_step IS NULL OR otp_last_step < ?)', [step, userId, step]);
  if (!r.affectedRows) return fail();
  wrongCode.reset(key);
  return { ok: true, via: 'otp' };
}

// ── 끄기 ── (확인은 부르는 쪽에서: 지금 비밀번호 + verifyOtp)
export async function disableOtp(userId) {
  await batch([
    ['UPDATE users SET otp_secret = NULL, otp_enabled_at = NULL, otp_last_step = NULL WHERE id = ?', [userId]],
    ['DELETE FROM otp_recovery_codes WHERE user_id = ?', [userId]],
  ]);
}

// ── 복구 코드 다시 만들기 ── 예전 코드는 모두 못 씀
export async function regenerateRecoveryCodes(userId) {
  if (!(await isOtpEnabled(userId))) throw new OtpError(409, 'OTP가 꺼져 있어요.');
  const codes = newRecoveryCodes();
  await batch(await recoveryInserts(userId, codes));
  return { recoveryCodes: codes };
}

// 테스트용: 횟수 제한 초기화
export const _resetOtpLimiter = (userId) => wrongCode.reset(String(userId));
