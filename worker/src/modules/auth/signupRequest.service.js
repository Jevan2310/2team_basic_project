// ── 가입 승인 (2026-12-18 포너) ──
// 회사 코드만 알면 누구나 가입해 바로 들어오던 것 → 가입은 "요청"으로 받고, 그 회사의 최종 관리자가 승인해야 계정(users)이 생긴다.
// 요청은 signup_requests 표에 따로 둔다 (0030 설명: users 에 섞으면 승인 전 사람이 채팅 · 조직도 같은 곳에 보일 수 있어서)
//
//   가입      POST /api/auth/signup                       → createSignupRequest (토큰 없이 202)
//   로그인    아이디 · 비밀번호가 승인 대기 요청과 맞으면  → "승인을 기다리는 중" 안내 (pendingLogin)
//   관리자    관리자 › 사용자 › 가입 요청 (목록은 관리자 이상, 승인 · 거절은 최종 관리자만 — admin.routes.js)
//   승인      approveSignupRequest: users 로 옮김 (비밀번호 해시 · 연락처 · 약관 동의 그대로) → 부서 없음 → '신규 입사자 안내' 방으로 (onboarding)
//   거절      rejectSignupRequest: 요청 줄만 지움 (개인정보를 남기지 않음. 기록은 admin_audit 에 이름 · 아이디만)
import { pool, batch } from '../../lib/db.js';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import { getIo } from '../../realtime/io.js';
import { ADMIN_ROLES_SQL } from '../../lib/roles.js';
import { CONSENT_ITEMS } from '../../../../shared/legal.js';
import { emailTakenMessage } from './recovery.service.js';
import { findUserById } from './auth.service.js';
import { deviceLabel } from '../../lib/userAgent.js';

// 한 회사에 쌓일 수 있는 승인 대기 요청 수. 회사 코드를 아는 누군가가 요청을 마구 쌓아 목록을 덮는 것 막기
// (같은 곳에서 1시간 20번 가입 제한은 auth.routes 의 signupPerIp 가 따로 함)
export const MAX_PENDING = 100;

// 오류: 화면에 그대로 보여 줄 글 + HTTP 상태
export class SignupRequestError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const EMAIL_LABEL = { workEmail: '회사 메일', googleEmail: '구글 메일' };

// 이 아이디 · 메일을 쓸 수 있는지 (이미 있는 계정 + 승인 대기 요청 둘 다 봄). 겹치면 안내 글, 괜찮으면 null
export async function signupConflict({ username, workEmail, googleEmail }) {
  const name = String(username ?? '').toLowerCase();
  const [[user]] = await pool.query('SELECT 1 AS x FROM users WHERE lower(username) = ? LIMIT 1', [name]);
  if (user) return '이미 쓰는 아이디예요.';
  const [[pending]] = await pool.query('SELECT 1 AS x FROM signup_requests WHERE lower(username) = ? LIMIT 1', [name]);
  if (pending) return '이미 쓰는 아이디예요.'; // 승인 대기 중인 아이디도 같은 안내 (누가 요청했는지 드러나지 않게)
  const taken = await emailTakenMessage({ workEmail, googleEmail });
  if (taken) return taken;
  for (const key of ['workEmail', 'googleEmail']) {
    const email = key === 'workEmail' ? workEmail : googleEmail;
    if (!email) continue;
    const [[row]] = await pool.query('SELECT 1 AS x FROM signup_requests WHERE lower(work_email) = ? OR lower(google_email) = ? LIMIT 1', [email.toLowerCase(), email.toLowerCase()]);
    if (row) return `이미 다른 사람이 쓰는 ${EMAIL_LABEL[key]}이에요.`;
  }
  return null;
}

// 가입 요청 만들기. contact 는 cleanContact 를 거친 값, agreements 는 consentError 로 이미 검사한 값
export async function createSignupRequest({ username, password, nickname, contact, agreements, ip, userAgent }) {
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM signup_requests');
  if (Number(n) >= MAX_PENDING) throw new SignupRequestError(429, '지금은 가입 요청이 너무 많이 쌓여 있어요. 관리자에게 먼저 처리를 부탁해 주세요.', 'SIGNUP_QUEUE_FULL');
  const conflict = await signupConflict({ username, workEmail: contact.workEmail, googleEmail: contact.googleEmail });
  if (conflict) throw new SignupRequestError(409, conflict);
  // 동의 기록은 승인할 때 user_consents 로 옮긴다. 화면이 본 버전 = 지금 버전 (consentError 가 확인함)
  const consents = CONSENT_ITEMS.map((item) => ({ doc: item.id, version: item.version, agreed: agreements?.[item.id] === true }));
  try {
    await pool.query(
      `INSERT INTO signup_requests (username, password_hash, nickname, work_email, google_email, office_phone, mobile_phone, consents, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        username,
        await hashPassword(password),
        nickname,
        contact.workEmail || null,
        contact.googleEmail || null,
        contact.officePhone || null,
        contact.mobilePhone || null,
        JSON.stringify(consents),
        ip ?? null,
        String(userAgent ?? '').slice(0, 300) || null,
      ],
    );
  } catch (err) {
    // 확인한 뒤 같은 순간 같은 아이디 · 메일로 요청이 하나 더 들어온 경우 (0030 의 UNIQUE 인덱스가 막음)
    if (err.code === 'ER_DUP_ENTRY') {
      const msg = String(err.message ?? '');
      if (msg.includes('work_email')) throw new SignupRequestError(409, '이미 다른 사람이 쓰는 회사 메일이에요.');
      if (msg.includes('google_email')) throw new SignupRequestError(409, '이미 다른 사람이 쓰는 구글 메일이에요.');
      throw new SignupRequestError(409, '이미 쓰는 아이디예요.');
    }
    throw err;
  }
  await notifySignupCount();
}

// 로그인 실패 때: 이 아이디 · 비밀번호가 승인 대기 요청과 맞는지 (맞으면 "승인 기다리는 중" 안내)
// 비밀번호까지 맞아야 true → 아이디만 넣어서 "가입 요청이 있는지" 알아낼 수 없음
export async function pendingLogin(username, password) {
  const [[row]] = await pool.query('SELECT password_hash AS hash FROM signup_requests WHERE lower(username) = lower(?)', [String(username ?? '')]);
  if (!row) return false;
  return verifyPassword(String(password ?? ''), row.hash);
}

export async function pendingCount() {
  const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM signup_requests');
  return Number(row?.n ?? 0);
}

// 관리자 화면 목록 (먼저 온 것부터). 비밀번호 해시 · 동의 원본은 내보내지 않음. 브라우저 정보는 "Chrome · Windows" 처럼 읽기 쉽게 (device)
export async function listSignupRequests() {
  const [rows] = await pool.query(
    `SELECT id, username, nickname, work_email AS workEmail, google_email AS googleEmail, office_phone AS officePhone, mobile_phone AS mobilePhone,
            ip, user_agent AS ua, created_at AS createdAt
       FROM signup_requests ORDER BY id`,
  );
  return rows.map(({ ua, ...r }) => ({ ...r, device: ua ? deviceLabel(ua) : null }));
}

async function findRequest(id) {
  const [[row]] = await pool.query('SELECT * FROM signup_requests WHERE id = ?', [id]);
  if (!row) throw new SignupRequestError(404, '이미 처리된 요청이에요. 목록을 새로 불러올게요.', 'SIGNUP_REQUEST_GONE');
  return row;
}

// 승인 → { user, request }. 계정 만들기 · 동의 기록 · 요청 지우기를 한 번에 (batch: 하나라도 실패하면 모두 되돌림)
export async function approveSignupRequest(id) {
  const r = await findRequest(id);
  // 요청을 받은 뒤 그 사이에 같은 아이디 · 메일을 다른 계정이 쓰게 됐을 수 있음 (관리자가 누군가의 메일을 바꾼 경우 등)
  const [[dupUser]] = await pool.query('SELECT 1 AS x FROM users WHERE lower(username) = lower(?) LIMIT 1', [r.username]);
  if (dupUser) throw new SignupRequestError(409, '그 사이 같은 아이디의 계정이 생겼어요. 이 요청은 거절하고 다시 가입해 달라고 해 주세요.');
  const taken = await emailTakenMessage({ workEmail: r.work_email?.toLowerCase(), googleEmail: r.google_email?.toLowerCase() });
  if (taken) throw new SignupRequestError(409, `${taken} 이 요청은 거절하고 다른 메일로 다시 가입해 달라고 해 주세요.`);

  let consents = [];
  try {
    consents = JSON.parse(r.consents);
  } catch {
    consents = [];
  }
  await batch([
    // 부서 없음 → '신규 입사자 안내' 방 (onboarding). 가입일(created_at)은 승인한 날 = 실제로 들어온 날
    [
      'INSERT INTO users (username, password_hash, nickname, department, work_email, google_email, office_phone, mobile_phone) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)',
      [r.username, r.password_hash, r.nickname, r.work_email, r.google_email, r.office_phone, r.mobile_phone],
    ],
    // 동의 시각은 실제로 동의한 때(요청 시각) 그대로
    ...consents.map((x) => [
      'INSERT INTO user_consents (user_id, doc, version, agreed, agreed_at, ip) SELECT id, ?, ?, ?, ?, ? FROM users WHERE username = ?',
      [x.doc, x.version, x.agreed ? 1 : 0, r.created_at, r.ip, r.username],
    ]),
    ['DELETE FROM signup_requests WHERE id = ?', [id]],
  ]);
  const [[made]] = await pool.query('SELECT id FROM users WHERE username = ?', [r.username]);
  await notifySignupCount();
  return { user: await findUserById(made.id), request: r };
}

// 거절 → 지운 요청 (기록 글용 이름 · 아이디)
export async function rejectSignupRequest(id) {
  const r = await findRequest(id);
  const [res] = await pool.query('DELETE FROM signup_requests WHERE id = ?', [id]);
  if (!res.affectedRows) throw new SignupRequestError(404, '이미 처리된 요청이에요. 목록을 새로 불러올게요.', 'SIGNUP_REQUEST_GONE');
  await notifySignupCount();
  return r;
}

// 관리자들의 모든 탭에 "가입 요청 수가 바뀌었다" → 관리자 페이지 '사용자' 탭 · 아이콘 줄의 빨간 숫자, 가입 요청 목록이 바로 맞춰짐
// (비밀번호 찾기 요청의 'admin:resets' 와 같은 방식). 알림이 실패해도 요청 처리 자체는 끝난 것으로
async function notifySignupCount() {
  try {
    const [admins] = await pool.query(`SELECT id FROM users WHERE role IN ${ADMIN_ROLES_SQL}`);
    const count = await pendingCount();
    for (const a of admins) getIo().to(`user:${a.id}`).emit('admin:signups', { count });
  } catch (err) {
    console.warn('[signup] 관리자 알림 실패', err.message);
  }
}
