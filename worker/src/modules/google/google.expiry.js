import { pool, NOW, kstString } from '../../lib/db.js';
import { waitUntil } from '../../env.js';
import { dropAccounts, unlock } from './google.store.js';
import { revokeToken } from './google.oauth.js';

// 구글 계정 연결 유지기간 (0018) — 관리자가 정한 일수가 지난 연결을 끊고 본인에게 알린다
//   구글 표(refresh token) 자체의 수명은 구글이 정해서 바꿀 수 없음 → 우리가 연결 시각(connected_at)부터 세어 끊는다
//   정하지 않았으면(null) 무제한. 캘린더 "주소로 연결"(calendar_feeds)은 구글 로그인이 아니라서 해당 없음
const KEY = 'google_link_days';
export const MAX_LINK_DAYS = 3650;

// 화면에서 온 값 → 일수 | null(무제한) | undefined(잘못된 값)
export function parseLinkDays(value) {
  if (value === null) return null;
  return Number.isInteger(value) && value >= 1 && value <= MAX_LINK_DAYS ? value : undefined;
}

// 이 시각까지 연결한 것은 기간이 지남 (DB 의 connected_at 과 같은 한국 시간 글자)
const cutoffOf = (days) => kstString(new Date(Date.now() - days * 86_400_000));

export async function getLinkDays() {
  const [[row]] = await pool.query('SELECT value FROM app_settings WHERE key = ?', [KEY]);
  return row ? Number(row.value) : null;
}

export async function setLinkDays(days) {
  if (days === null) return pool.query('DELETE FROM app_settings WHERE key = ?', [KEY]);
  return pool.query(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = ${NOW}`,
    [KEY, String(days)],
  );
}

// 지금 연결된 사람 수 + 이 기간으로 정하면 바로 끊기는 사람 수 · 그 사람들이 만든 구글 문서 수 (저장 전 확인용)
export async function expiryPreview(days) {
  const cutoff = days === null ? '' : cutoffOf(days); // '' 보다 작은 시각은 없음 → 0명
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS connected,
            COALESCE(SUM(a.connected_at <= ?), 0) AS expiring,
            COALESCE(SUM(CASE WHEN a.connected_at <= ? THEN
              (SELECT COUNT(*) FROM google_files g JOIN files f ON f.id = g.file_id WHERE g.owner_id = a.user_id AND f.deleted_at IS NULL) END), 0) AS docs
       FROM google_accounts a`,
    [cutoff, cutoff],
  );
  return { connected: Number(row.connected), expiring: Number(row.expiring), docs: Number(row.docs) };
}

// 기간이 지난 연결 끊기. 예약 실행(index.js scheduled, 2시간마다)과 관리자가 기간을 바꾼 직후에 부름 → 끊은 사람 수
export async function expireDue() {
  const days = await getLinkDays();
  if (days === null) return 0;
  const gone = await dropAccounts('connected_at <= ?', [cutoffOf(days)], 'expired');
  if (gone.length) waitUntil(revokeAll(gone)); // 구글 쪽 허락 취소는 느릴 수 있어서 응답 뒤에
  return gone.length;
}

async function revokeAll(gone) {
  for (const row of gone) {
    // 같은 구글 계정을 아직 쓰는 다른 사람이 있으면 취소하지 않음 (구글은 계정 · 앱 단위로 취소해서 그 사람까지 끊김)
    const [[shared]] = await pool.query('SELECT 1 AS yes FROM google_accounts WHERE lower(google_email) = lower(?) LIMIT 1', [row.google_email]);
    const token = shared ? null : await unlock(row.refresh_token);
    if (token) await revokeToken(token);
  }
}
