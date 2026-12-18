// 보안 등록 필수 (2026-12-18) — 관리자 페이지 '정책' 의 스위치로 켜고 끔 (기본 꺼짐)
//
// 켜져 있으면: 봇이 아닌 모든 사람은 ① 보안 서약에 동의하고 ② 본인 확인 수단을 하나 이상 등록해야 기능을 쓸 수 있다
//   수단 = 인증된 회사 메일 · OTP · 지금 주소에서 만든 패스키 (셋 중 하나만 있어도 됨)
// 안 되면 "가장 낮은 권한" 처럼 동작: 설정 › 보안(서약 · 등록)과 내 정보 확인 · 로그아웃만 되고 나머지 API · 실시간 연결은 막힘
//   원래 권한(role)은 DB 에서 바꾸지 않는다 → 등록하는 순간 다음 요청부터 원래 권한 그대로 돌아옴
// 저장: 스위치 = app_settings('security_required' = '1'), 서약 = user_consents(doc 'security_pledge', 버전)
import { pool, NOW } from '../../lib/db.js';
import { perCompany } from '../../env.js';
import { SECURITY_PLEDGE } from '../../../../shared/legal.js';

const KEY = 'security_required';
const CACHE_MS = 10_000; // 스위치 값은 요청마다 DB 를 읽지 않게 잠깐 기억 (이 Worker 안에서만 — 다른 곳은 최대 10초 늦게 바뀜)
const cache = perCompany(null); // { on, at } — 회사마다 따로 (env.js)

export async function isSecurityRequired() {
  const hit = cache.get();
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.on;
  const [[row]] = await pool.query('SELECT value FROM app_settings WHERE key = ?', [KEY]);
  const on = row?.value === '1';
  cache.set({ on, at: Date.now() });
  return on;
}

export async function setSecurityRequired(on) {
  cache.clear();
  if (!on) return pool.query('DELETE FROM app_settings WHERE key = ?', [KEY]);
  return pool.query(`INSERT INTO app_settings (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = '1', updated_at = ${NOW}`, [KEY]);
}
export const _resetGateCache = () => {
  cache.clear();
};

// 한 사람의 상태. rpID: 지금 주소 (없으면 패스키는 안 셈)
export async function securityState(userId, rpID = null) {
  const [[row]] = await pool.query(
    `SELECT
       (SELECT agreed_at FROM user_consents WHERE user_id = u.id AND doc = ? AND version = ? AND agreed = 1) AS pledgedAt,
       (u.work_email IS NOT NULL AND u.work_email_verified = lower(u.work_email)) AS email,
       (u.otp_enabled_at IS NOT NULL) AS otp,
       (SELECT COUNT(*) FROM passkeys p WHERE p.user_id = u.id AND p.rp_id = ?) AS passkeys
     FROM users u WHERE u.id = ?`,
    [SECURITY_PLEDGE.id, SECURITY_PLEDGE.version, rpID ?? '', userId],
  );
  if (!row) return null;
  const factors = { email: Boolean(row.email), otp: Boolean(row.otp), passkey: Number(row.passkeys) > 0 };
  const pledged = Boolean(row.pledgedAt);
  return { pledged, pledgedAt: row.pledgedAt ?? null, factors, ok: pledged && (factors.email || factors.otp || factors.passkey) };
}

// 막아야 하는지 (스위치가 꺼져 있거나 봇이면 false)
export async function isSecurityLocked(user, rpID = null) {
  if (!user || user.role === 'bot') return false;
  if (!(await isSecurityRequired())) return false;
  const state = await securityState(user.id, rpID);
  return !state?.ok;
}

// 서약 동의 기록 (버전이 같으면 한 번만)
export async function agreePledge(userId, version, ip) {
  if (version !== SECURITY_PLEDGE.version) return false;
  await pool.query(
    'INSERT INTO user_consents (user_id, doc, version, agreed, ip) VALUES (?, ?, ?, 1, ?) ON CONFLICT (user_id, doc, version) DO NOTHING',
    [userId, SECURITY_PLEDGE.id, SECURITY_PLEDGE.version, ip ?? null],
  );
  return true;
}

// 관리자 화면용: 지금 켜면 막히는 사람 수 (봇 제외). rpID = 관리자가 보고 있는 주소
export async function gatePreview(rpID = null) {
  const [rows] = await pool.query(
    `SELECT u.id,
       EXISTS (SELECT 1 FROM user_consents c WHERE c.user_id = u.id AND c.doc = ? AND c.version = ? AND c.agreed = 1) AS pledged,
       (u.work_email IS NOT NULL AND u.work_email_verified = lower(u.work_email)) AS email,
       (u.otp_enabled_at IS NOT NULL) AS otp,
       EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id AND p.rp_id = ?) AS passkey
     FROM users u WHERE u.role <> 'bot'`,
    [SECURITY_PLEDGE.id, SECURITY_PLEDGE.version, rpID ?? ''],
  );
  const ready = rows.filter((r) => r.pledged && (r.email || r.otp || r.passkey));
  return { total: rows.length, ready: ready.length, unready: rows.length - ready.length, readyIds: new Set(ready.map((r) => r.id)) };
}

// 막혀 있어도 되는 요청 (설정 › 보안에 필요한 것만)
export function allowedWhileLocked(method, path) {
  if (path === '/api/auth/me' && method === 'GET') return true;
  if (path.startsWith('/api/security')) return true; // 서약 · 상태 · OTP · 이메일 · 패스키
  if (path === '/api/users/me/password/verify' || path === '/api/users/me/password' || path === '/api/users/me/password-status') return true;
  if (path === '/api/users/me' && method === 'PATCH') return true; // 구글 메일 등 (회사 메일은 보안에서만)
  // 설정 › 보안의 로그인된 기기 · 기억된 브라우저 (2026-12-18) — 잠긴 동안에도 모르는 기기를 끊을 수 있게
  if (path === '/api/auth/sessions' || path.startsWith('/api/auth/sessions/')) return true;
  if (path === '/api/auth/trusted-browsers' || path.startsWith('/api/auth/trusted-browsers/') || path === '/api/auth/trust/touch') return true;
  return false;
}
