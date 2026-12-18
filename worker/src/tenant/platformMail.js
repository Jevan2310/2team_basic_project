import { config } from '../env.js';
import { hmacHex, sameBytes } from '../lib/crypto.js';
import { sendMail, mailConfigured } from '../lib/mailer.js';
import { q } from './platform.js';

// 회사 밖에서 보내는 메일 (멀티 테넌시, 2026-12-18) — 회사 DB 가 아직 없거나 어느 회사인지 모를 때라 플랫폼 공용 DB(D1)에 둔다
//   new_company  새 회사 만들기: 최종 관리자 메일로 6자리 코드 → 맞아야 회사를 만듦 (회사 코드 찾기 메일을 받을 수 있게, 오타 방지)
//   find         회사 코드 찾기: 최종 관리자 메일로 그 사람이 관리하는 회사 코드를 보냄 (코드 없음, 1분 간격만 셈)
// 화면 문구 · 규칙은 설정 › 이메일 인증(modules/security/email.service.js)과 같게: 10분, 5번 틀리면 끝, 다시 보내기 1분 뒤
export const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const enc = new TextEncoder();

export class PlatformMailError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

export const cleanEmail = (email) => {
  const e = String(email ?? '').trim().toLowerCase();
  return EMAIL_RE.test(e) && e.length <= 100 ? e : null;
};

const codeHash = (email, purpose, code) => hmacHex(config.jwtSecret, `platform-mail:${purpose}:${email}:${code}`);

function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}

// 같은 메일 · 같은 용도는 1분에 한 번 (기록을 남기거나 덮어씀). 기다려야 하면 오류
async function reserve(email, purpose, hash) {
  const now = Date.now();
  const [prev] = await q('SELECT created_at AS createdAt FROM platform_email_codes WHERE email = ? AND purpose = ?', email, purpose);
  const waited = prev ? (now - Number(prev.createdAt)) / 1000 : Infinity;
  if (waited < RESEND_SECONDS) throw new PlatformMailError(429, '조금 뒤에 다시 보내 주세요.', { wait: Math.ceil(RESEND_SECONDS - waited) });
  await q(
    `INSERT INTO platform_email_codes (email, purpose, code_hash, attempts, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?)
     ON CONFLICT (email, purpose) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`,
    email,
    purpose,
    hash,
    now + CODE_MINUTES * 60_000,
    now,
  );
}

async function mail(to, subject, text, html) {
  try {
    return await sendMail({ to, subject, text, html });
  } catch (err) {
    console.error('[mail] 보내기 실패', err?.message);
    throw new PlatformMailError(502, '메일을 보내지 못했어요. 잠시 뒤 다시 해 주세요.');
  }
}

// 새 회사 만들기: 코드 보내기 → { demo, demoCode? } (메일 설정이 없는 로컬은 화면에 코드를 보여 줌, 설정 › 이메일과 같음)
export async function sendNewCompanyCode(rawEmail) {
  const email = cleanEmail(rawEmail);
  if (!email) throw new PlatformMailError(400, '메일 주소 모양을 확인해 주세요. (예: name@company.com)');
  const code = newCode();
  await reserve(email, 'new_company', await codeHash(email, 'new_company', code));
  const result = await mail(
    email,
    `[TAVO] 새 회사 만들기 인증 코드 ${code}`,
    `TAVO 새 회사 만들기 인증 코드: ${code}\n\n${CODE_MINUTES}분 안에 화면에 넣어 주세요.\n직접 요청하지 않았다면 이 메일은 무시해 주세요.`,
    `<div style="font-family:sans-serif;line-height:1.6"><p>TAVO 새 회사 만들기 인증 코드</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>${CODE_MINUTES}분 안에 화면에 넣어 주세요.<br>직접 요청하지 않았다면 이 메일은 무시해 주세요.</p></div>`,
  ).catch(async (err) => {
    await q("DELETE FROM platform_email_codes WHERE email = ? AND purpose = 'new_company'", email);
    throw err;
  });
  return { demo: result.demo, ...(result.demo ? { demoCode: code } : {}) };
}

// 새 회사 만들기: 코드 확인 + 쓰기로 잡기 → 맞으면 { email, row } (row: 실패하면 restoreNewCompanyCode 로 되돌릴 값)
//   - 틀린 횟수는 확인 "전에" 한 번에 올린다 (UPDATE … attempts < 5 RETURNING) → 동시에 여러 번 보내도 5번 넘게 못 맞혀 봄
//   - 맞으면 바로 지워서(DELETE … RETURNING) 한 코드로 회사 하나만. 회사 만들기가 실패하면 되돌려 같은 코드로 다시 할 수 있게
export async function claimNewCompanyCode(rawEmail, rawCode) {
  const email = cleanEmail(rawEmail);
  const code = String(rawCode ?? '').replace(/\s/g, '');
  if (!email) throw new PlatformMailError(400, '회사 메일로 인증 코드를 먼저 받아 주세요.', { code: 'EMAIL_CODE_REQUIRED' });
  const [row] = await q(
    `UPDATE platform_email_codes SET attempts = attempts + 1
      WHERE email = ? AND purpose = 'new_company' AND code_hash IS NOT NULL AND attempts < ?
      RETURNING code_hash AS hash, attempts, expires_at AS expiresAt, created_at AS createdAt`,
    email,
    MAX_ATTEMPTS,
  );
  if (!row) {
    const [any] = await q("SELECT attempts FROM platform_email_codes WHERE email = ? AND purpose = 'new_company' AND code_hash IS NOT NULL", email);
    if (any) throw new PlatformMailError(429, '너무 많이 틀렸어요. 코드를 다시 받아 주세요.', { code: 'EMAIL_CODE_REQUIRED' });
    throw new PlatformMailError(400, '회사 메일로 인증 코드를 먼저 받아 주세요.', { code: 'EMAIL_CODE_REQUIRED' });
  }
  if (Number(row.expiresAt) < Date.now()) throw new PlatformMailError(400, '코드 시간이 지났어요. 다시 받아 주세요.', { code: 'EMAIL_CODE_REQUIRED' });
  const ok = /^\d{6}$/.test(code) && sameBytes(enc.encode(await codeHash(email, 'new_company', code)), enc.encode(row.hash));
  if (!ok) {
    const left = MAX_ATTEMPTS - row.attempts;
    throw new PlatformMailError(400, left > 0 ? `코드가 맞지 않아요. (${left}번 남음)` : '너무 많이 틀렸어요. 코드를 다시 받아 주세요.', { code: 'EMAIL_CODE_WRONG' });
  }
  const taken = await q("DELETE FROM platform_email_codes WHERE email = ? AND purpose = 'new_company' AND code_hash = ? RETURNING email", email, row.hash);
  if (!taken.length) throw new PlatformMailError(409, '이 코드는 방금 다른 요청에서 쓰였어요. 코드를 다시 받아 주세요.', { code: 'EMAIL_CODE_REQUIRED' });
  return { email, row };
}

// 회사 만들기가 실패했을 때 코드를 되돌림 (그사이 새 코드를 받았으면 그대로 둠)
export async function restoreNewCompanyCode({ email, row }) {
  await q(
    `INSERT INTO platform_email_codes (email, purpose, code_hash, attempts, expires_at, created_at) VALUES (?, 'new_company', ?, ?, ?, ?)
     ON CONFLICT (email, purpose) DO NOTHING`,
    email,
    row.hash,
    row.attempts,
    row.expiresAt,
    row.createdAt,
  );
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// 회사 코드 찾기: 그 메일이 최종 관리자인 회사들(companies)을 메일로 보냄. 없으면 아무것도 안 보냄
// 화면에는 있든 없든 같은 답을 바로 준다(index.js) — 메일은 응답 뒤에(waitUntil) 보내서, 걸리는 시간 · 메일 실패로도 알아낼 수 없게
// 같은 메일은 1분에 한 번 (reserveFind — 있든 없든 똑같이 셈)
export const reserveFind = (email) => reserve(email, 'find', null);
export const demoMail = () => !mailConfigured();

export async function mailCompanyCodes(email, companies) {
  if (!companies.length) return;
  const lines = companies.map((c) => `- ${c.name} : ${c.slug}`).join('\n');
  const items = companies.map((c) => `<li><b>${escapeHtml(c.name)}</b> — 회사 코드 <code style="font-size:16px">${escapeHtml(c.slug)}</code></li>`).join('');
  await mail(
    email,
    '[TAVO] 회사 코드 안내',
    `이 메일로 관리하는 TAVO 회사입니다.\n\n${lines}\n\n로그인 화면에서 회사 코드를 넣어 주세요.\n직접 요청하지 않았다면 이 메일은 무시해 주세요.`,
    `<div style="font-family:sans-serif;line-height:1.6"><p>이 메일로 관리하는 TAVO 회사입니다.</p><ul>${items}</ul><p>로그인 화면에서 회사 코드를 넣어 주세요.<br>직접 요청하지 않았다면 이 메일은 무시해 주세요.</p></div>`,
  );
}
