import { pool, NOW } from '../../lib/db.js';
import { config } from '../../env.js';
import { lockText, unlockText } from '../../lib/crypto.js';
import { refreshAccessToken, reconnectError, googleError } from './google.oauth.js';

// 구글 연결 정보를 DB 에 넣고 꺼내는 곳.
// refresh token 은 잠가서(AES-256-GCM, Web Crypto) 저장하고, 1시간짜리 access token 은 Worker 메모리에만 잠깐 둔다
// (잠근 모양은 Express 판과 같아서 열쇠 재료가 같으면 서로 풀 수 있다)
const LABEL = 'teamtalk-google-token';
export const lock = (text) => lockText(text, config.google.tokenKey, LABEL);
export const unlock = (value) => unlockText(value, config.google.tokenKey, LABEL); // 열쇠가 바뀌었거나 망가졌으면 null

// userId → { token, expiresAt } (Worker 가 새로 뜨면 비워지고, 필요할 때 refresh token 으로 다시 받는다)
const accessCache = new Map();

export async function saveAccount(userId, { email, refreshToken, scope, accessToken, expiresIn }) {
  await pool.query(
    `INSERT INTO google_accounts (user_id, google_email, refresh_token, scope) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token = excluded.refresh_token,
       scope = excluded.scope, connected_at = ${NOW}`,
    [userId, email, await lock(refreshToken), scope.slice(0, 500)],
  );
  if (accessToken) accessCache.set(userId, { token: accessToken, expiresAt: Date.now() + expiresIn * 1000 });
}

// 화면에 보여 줄 연결 상태 (표 값은 내보내지 않음)
export async function getAccount(userId) {
  const [[row]] = await pool.query('SELECT google_email AS email, scope, connected_at AS connectedAt FROM google_accounts WHERE user_id = ?', [userId]);
  return row ?? null;
}

// 연결 끊기: DB 에서 지우고, 구글에 취소 요청을 보낼 수 있게 풀린 refresh token 을 돌려준다
export async function removeAccount(userId) {
  accessCache.delete(userId);
  const [gone] = await pool.query('DELETE FROM google_accounts WHERE user_id = ? RETURNING refresh_token', [userId]);
  return gone[0] ? unlock(gone[0].refresh_token) : null;
}

export const forgetAccessToken = (userId) => accessCache.delete(userId);

// 지금 쓸 수 있는 access token. 1분 안에 만료될 것이면 미리 새로 받는다
export async function accessTokenFor(userId) {
  const cached = accessCache.get(userId);
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

  const [[row]] = await pool.query('SELECT refresh_token FROM google_accounts WHERE user_id = ?', [userId]);
  if (!row) throw googleError(409, '구글 캘린더가 연결돼 있지 않아요.', 'google_not_connected');
  const refreshToken = await unlock(row.refresh_token);
  if (!refreshToken) {
    await removeAccount(userId);
    throw reconnectError();
  }
  try {
    const fresh = await refreshAccessToken(refreshToken);
    accessCache.set(userId, { token: fresh.accessToken, expiresAt: Date.now() + fresh.expiresIn * 1000 });
    if (fresh.refreshToken) await pool.query('UPDATE google_accounts SET refresh_token = ? WHERE user_id = ?', [await lock(fresh.refreshToken), userId]);
    return fresh.accessToken;
  } catch (err) {
    if (err.code === 'google_reconnect') await removeAccount(userId); // 구글에서 허락을 취소했거나 만료 → 다시 연결하게
    throw err;
  }
}
