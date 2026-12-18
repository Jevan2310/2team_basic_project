// 이메일 인증 (2026-12-18, 설정 › 이메일) — 0022_email_verify.sql
//
// 회사 메일: [인증하기] → 6자리 코드 메일(Gmail, 없으면 시연 모드) → 코드 입력 → 인증
//   [변경하기] → 새 주소 입력 → 새 주소로 코드 → 맞히면 그때 회사 메일이 새 주소로 바뀌고 인증됨 (인증 전에는 안 바뀜)
//   - 코드는 HMAC 해시만 저장, 10분 지나면 끝, 5번 틀리면 끝, 다시 보내기는 1분 뒤부터
//   - 인증한 주소를 work_email_verified 에 적어 두고, 지금 회사 메일과 같을 때만 "인증됨" (메일을 바꾸면 자동으로 풀림)
// 구글 메일: 구글 계정 연결(구글 로그인으로 확인된 주소)과 같으면 메일 없이 "인증됨"
// 기기 인증(부팀장): sendEmailCode(userId, 'device') → checkEmailCode(userId, code, 'device') — 인증된 회사 메일로만 보냄
import { pool, NOW, kstString } from '../../lib/db.js';
import { config } from '../../env.js';
import { hmacHex, sameBytes } from '../../lib/crypto.js';
import { sendMail, mailConfigured } from '../../lib/mailer.js';
import { emailTakenMessage, emailDuplicateMessage } from '../auth/recovery.service.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CODE_MINUTES = 10;
export const MAX_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;
const PURPOSES = new Set(['settings', 'device']);

export class EmailError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

const lower = (s) => (s ? String(s).trim().toLowerCase() : null);
const codeHash = (userId, purpose, code) => hmacHex(config.otpKey, `email-code:${userId}:${purpose}:${code}`);
const enc = new TextEncoder();

// 가운데 가리기: name@company.com → na**@company.com
export function maskEmail(email) {
  const [id, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${id.slice(0, 2)}${'*'.repeat(Math.min(4, Math.max(2, id.length - 2)))}@${domain}`;
}

function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}

async function readUser(userId) {
  const [[row]] = await pool.query(
    `SELECT u.work_email AS workEmail, u.work_email_verified AS workVerified, u.work_email_verified_at AS workVerifiedAt,
            u.google_email AS googleEmail, g.google_email AS linkedGoogle
       FROM users u LEFT JOIN google_accounts g ON g.user_id = u.id WHERE u.id = ?`,
    [userId],
  );
  return row ?? null;
}

const isWorkVerified = (row) => Boolean(row?.workEmail && row.workVerified && lower(row.workEmail) === row.workVerified);

// ── 상태 ── 설정 화면용
export async function emailStatus(userId) {
  const row = await readUser(userId);
  if (!row) throw new EmailError(404, '사용자를 찾을 수 없어요.');
  const workVerified = isWorkVerified(row);
  return {
    workEmail: row.workEmail ?? null,
    workVerified,
    workVerifiedAt: workVerified ? row.workVerifiedAt : null,
    googleEmail: row.googleEmail ?? null,
    googleLinked: row.linkedGoogle ?? null, // 구글 계정 연결로 확인된 주소
    googleVerified: Boolean(row.googleEmail && row.linkedGoogle && lower(row.googleEmail) === lower(row.linkedGoogle)),
    demo: !mailConfigured(), // 시연 모드 (메일을 실제로 보내지 않음)
  };
}

// 회사 메일이 인증돼 있는지만 (기기 인증에서 "이메일로 확인" 을 보여 줄지)
export async function isWorkEmailVerified(userId) {
  return isWorkVerified(await readUser(userId));
}

// ── 코드 보내기 ── 반환 { sentTo: 가린 주소, demo, demoCode? (시연 모드일 때만) }
//   newEmail: (settings 만) 바꿀 새 주소 — 코드를 새 주소로 보내고, 맞히면 그때 바뀜. 없으면 지금 회사 메일 인증
export async function sendEmailCode(userId, purpose = 'settings', { newEmail } = {}) {
  if (!PURPOSES.has(purpose)) throw new EmailError(400, '잘못된 요청이에요.');
  const row = await readUser(userId);
  if (!row) throw new EmailError(404, '사용자를 찾을 수 없어요.');
  let target = lower(row.workEmail);
  if (purpose === 'settings' && newEmail !== undefined && newEmail !== null) {
    const next = lower(newEmail);
    if (!next || next.length > 254 || !EMAIL_RE.test(next)) throw new EmailError(400, '메일 주소 모양을 확인해 주세요. (예: name@company.com)');
    if (next === target && isWorkVerified(row)) throw new EmailError(409, '지금 쓰는 메일과 같아요.');
    const taken = await emailTakenMessage({ workEmail: next }, userId);
    if (taken) throw new EmailError(409, taken);
    target = next;
  } else {
    if (!target) throw new EmailError(400, '회사 메일이 없어요. [변경하기]로 먼저 넣어 주세요.');
    if (purpose === 'device' && !isWorkVerified(row)) throw new EmailError(409, '인증된 회사 메일이 없어요.');
    if (purpose === 'settings' && isWorkVerified(row)) throw new EmailError(409, '이미 인증된 메일이에요.');
  }

  // 다시 보내기는 1분 뒤부터
  const [[prev]] = await pool.query('SELECT created_at AS createdAt FROM email_codes WHERE user_id = ? AND purpose = ?', [userId, purpose]);
  if (prev) {
    const waited = (Date.now() - new Date(`${prev.createdAt.replace(' ', 'T')}+09:00`).getTime()) / 1000;
    if (waited < RESEND_SECONDS) throw new EmailError(429, '조금 뒤에 다시 보내 주세요.', { wait: Math.ceil(RESEND_SECONDS - waited) });
  }

  const email = target;
  const code = newCode();
  const expiresAt = kstString(new Date(Date.now() + CODE_MINUTES * 60 * 1000));
  await pool.query(
    `INSERT INTO email_codes (user_id, purpose, email, code_hash, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ${NOW})
     ON CONFLICT (user_id, purpose) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash, attempts = 0,
       expires_at = excluded.expires_at, created_at = excluded.created_at`,
    [userId, purpose, email, await codeHash(userId, purpose, code), expiresAt],
  );

  const what = purpose === 'device' ? '새 기기 로그인 확인' : '회사 메일 인증';
  let result;
  try {
    result = await sendMail({
      to: email,
      subject: `[TAVO] ${what} 코드 ${code}`,
      text: `TAVO ${what} 코드: ${code}\n\n${CODE_MINUTES}분 안에 화면에 넣어 주세요.\n직접 요청하지 않았다면 이 메일은 무시해 주세요.`,
      html: `<div style="font-family:sans-serif;line-height:1.6"><p>TAVO ${what} 코드</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>${CODE_MINUTES}분 안에 화면에 넣어 주세요.<br>직접 요청하지 않았다면 이 메일은 무시해 주세요.</p></div>`,
    });
  } catch (err) {
    console.error('[mail] 보내기 실패', err?.message);
    await pool.query('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?', [userId, purpose]);
    throw new EmailError(502, '메일을 보내지 못했어요. 잠시 뒤 다시 해 주세요.');
  }
  return { sentTo: maskEmail(email), demo: result.demo, ...(result.demo ? { demoCode: code } : {}) };
}

// ── 코드 확인 ── 맞으면 { ok: true } (settings 면 인증 표시까지), 틀리면 EmailError
export async function checkEmailCode(userId, code, purpose = 'settings') {
  if (!PURPOSES.has(purpose)) throw new EmailError(400, '잘못된 요청이에요.');
  const clean = String(code ?? '').replace(/\s/g, '');
  const [[row]] = await pool.query(
    'SELECT email, code_hash AS hash, attempts, expires_at AS expiresAt FROM email_codes WHERE user_id = ? AND purpose = ?',
    [userId, purpose],
  );
  if (!row) throw new EmailError(400, '먼저 코드를 받아 주세요.');
  if (row.expiresAt < kstString()) {
    await pool.query('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?', [userId, purpose]);
    throw new EmailError(400, '코드 시간이 지났어요. 다시 받아 주세요.');
  }
  if (row.attempts >= MAX_ATTEMPTS) throw new EmailError(429, '너무 많이 틀렸어요. 코드를 다시 받아 주세요.');
  const ok = /^\d{6}$/.test(clean) && sameBytes(enc.encode(await codeHash(userId, purpose, clean)), enc.encode(row.hash));
  if (!ok) {
    await pool.query('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ?', [userId, purpose]);
    const left = MAX_ATTEMPTS - row.attempts - 1;
    throw new EmailError(400, left > 0 ? `코드가 맞지 않아요. (${left}번 남음)` : '너무 많이 틀렸어요. 코드를 다시 받아 주세요.');
  }
  // 한 번 쓰면 끝 — 동시에 두 번 들어와도 지우기에 성공한 쪽만 통과
  const [del] = await pool.query('DELETE FROM email_codes WHERE user_id = ? AND purpose = ? AND code_hash = ?', [userId, purpose, row.hash]);
  if (!del.affectedRows) throw new EmailError(400, '먼저 코드를 받아 주세요.');
  if (purpose === 'settings') {
    // 코드를 받은 주소 = 확인된 주소 → 회사 메일을 그 주소로 (변경이면 여기서 바뀜) + 인증 표시
    try {
      await pool.query(`UPDATE users SET work_email = ?, work_email_verified = ?, work_email_verified_at = ${NOW} WHERE id = ?`, [row.email, row.email, userId]);
    } catch (err) {
      const dup = emailDuplicateMessage(err); // 그사이 다른 사람이 같은 주소를 씀
      if (dup) throw new EmailError(409, dup);
      throw err;
    }
  }
  return { ok: true, email: row.email };
}
