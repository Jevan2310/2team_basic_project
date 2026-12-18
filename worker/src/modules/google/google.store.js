import { pool, batch, NOW } from '../../lib/db.js';
import { config, tenantKey } from '../../env.js';
import { lockText, unlockText } from '../../lib/crypto.js';
import { getIo } from '../../realtime/io.js';
import { refreshAccessToken, reconnectError, googleError } from './google.oauth.js';

// 구글 연결 정보를 DB 에 넣고 꺼내는 곳.
// refresh token 은 잠가서(AES-256-GCM, Web Crypto) 저장하고, 1시간짜리 access token 은 Worker 메모리에만 잠깐 둔다
// (잠근 모양은 Express 판과 같아서 열쇠 재료가 같으면 서로 풀 수 있다)
const LABEL = 'teamtalk-google-token';
export const lock = (text) => lockText(text, config.google.tokenKey, LABEL);
export const unlock = (value) => unlockText(value, config.google.tokenKey, LABEL); // 열쇠가 바뀌었거나 망가졌으면 null

// tenantKey(userId) → { token, expiresAt } (회사마다 사람 번호가 겹쳐서 회사 코드를 붙임, env.js) (Worker 가 새로 뜨면 비워지고, 필요할 때 refresh token 으로 다시 받는다)
const accessCache = new Map();

export async function saveAccount(userId, { email, refreshToken, scope, accessToken, expiresIn }) {
  await pool.query(
    `INSERT INTO google_accounts (user_id, google_email, refresh_token, scope) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token = excluded.refresh_token,
       scope = excluded.scope, connected_at = ${NOW}`,
    [userId, email, await lock(refreshToken), scope.slice(0, 500)],
  );
  await clearLostLink(userId); // 다시 연결했으니 "끊겼어요" 알림은 필요 없음
  if (accessToken) accessCache.set(tenantKey(userId), { token: accessToken, expiresAt: Date.now() + expiresIn * 1000 });
}

// 화면에 보여 줄 연결 상태 (표 값은 내보내지 않음)
export async function getAccount(userId) {
  const [[row]] = await pool.query('SELECT google_email AS email, scope, connected_at AS connectedAt FROM google_accounts WHERE user_id = ?', [userId]);
  return row ?? null;
}

// 연결 끊기: DB 에서 지우고, 구글에 취소 요청을 보낼 수 있게 풀린 refresh token 을 돌려준다
export async function removeAccount(userId) {
  accessCache.delete(tenantKey(userId));
  const [gone] = await pool.query('DELETE FROM google_accounts WHERE user_id = ? RETURNING refresh_token', [userId]);
  return gone[0] ? unlock(gone[0].refresh_token) : null;
}

// 본인이 끊은 것이 아닌 끊김 (유지기간 지남 'expired' · 구글 쪽에서 끊김 'revoked'): 알림을 남기고 지운다 → 지운 줄들
//   where 는 이 파일 · google.expiry.js 의 정해진 글만. 두 쿼리가 한 묶음이라 알림 없이 끊기거나 그 반대가 되지 않음
//   접속 중이면 google:lost 로 바로, 아니면 다음에 들어올 때 GET /api/google/lost 로 본다
export async function dropAccounts(where, params, reason) {
  const [, res] = await batch([
    [
      `INSERT INTO google_lost_links (user_id, google_email, reason) SELECT user_id, google_email, ? FROM google_accounts WHERE ${where}
       ON CONFLICT (user_id) DO UPDATE SET google_email = excluded.google_email, reason = excluded.reason, lost_at = ${NOW}`,
      [reason, ...params],
    ],
    [`DELETE FROM google_accounts WHERE ${where} RETURNING user_id, google_email, refresh_token`, params],
  ]);
  for (const row of res.results) accessCache.delete(tenantKey(row.user_id));
  getIo().to(res.results.map((r) => `user:${r.user_id}`)).emit('google:lost', { reason });
  return res.results;
}

export async function getLostLink(userId) {
  const [[row]] = await pool.query('SELECT google_email AS email, reason, lost_at AS lostAt FROM google_lost_links WHERE user_id = ?', [userId]);
  return row ?? null;
}
export const clearLostLink = (userId) => pool.query('DELETE FROM google_lost_links WHERE user_id = ?', [userId]);

export const forgetAccessToken = (userId) => accessCache.delete(tenantKey(userId));

// 지금 쓸 수 있는 access token. 1분 안에 만료될 것이면 미리 새로 받는다
export async function accessTokenFor(userId) {
  const cached = accessCache.get(tenantKey(userId));
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

  const [[row]] = await pool.query('SELECT refresh_token FROM google_accounts WHERE user_id = ?', [userId]);
  if (!row) throw googleError(409, '구글 캘린더가 연결돼 있지 않아요.', 'google_not_connected');
  const refreshToken = await unlock(row.refresh_token);
  // 확인한 그 표일 때만 지움 (그사이 다시 연결했으면 새 연결은 그대로)
  const lost = () => dropAccounts('user_id = ? AND refresh_token = ?', [userId, row.refresh_token], 'revoked');
  if (!refreshToken) {
    await lost();
    throw reconnectError();
  }
  try {
    const fresh = await refreshAccessToken(refreshToken);
    accessCache.set(tenantKey(userId), { token: fresh.accessToken, expiresAt: Date.now() + fresh.expiresIn * 1000 });
    if (fresh.refreshToken) await pool.query('UPDATE google_accounts SET refresh_token = ? WHERE user_id = ?', [await lock(fresh.refreshToken), userId]);
    return fresh.accessToken;
  } catch (err) {
    if (err.code === 'google_reconnect') await lost(); // 구글에서 허락을 취소했거나 만료 → 다시 연결하게
    throw err;
  }
}
