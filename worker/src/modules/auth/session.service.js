import { pool, batch, NOW } from '../../lib/db.js';
import { randomHex } from '../../lib/crypto.js';
import { getIo } from '../../realtime/io.js';
import { deviceLabel, deviceKind } from '../../lib/userAgent.js';
import { KEEP_LOGIN_DAYS } from './auth.service.js';

// ── 로그인 세션 · 로그인 기록 (2026-12-17, 관리자 페이지 '사용자' 탭) ──
// 로그인 하나 = login_logs 의 한 줄 (0029, 2026-12-18). 한 계정 PC 1대 · 모바일 1대 (종환님 결정):
//   같은 종류로 새로 로그인하면 예전 것은 'replaced' 로 끝 (startSession). 다른 종류는 그대로.
//   끝내는 곳: 로그아웃 · 기기 관리의 원격 로그아웃(revoked) · 비밀번호 변경(다른 기기 전부) · 관리자 강제 · 임시 비밀번호(전부)
//   (예전 0015: 한 사람은 한 곳에서만 — users.session_id 하나. 그 칸은 이제 "가장 최근 로그인"으로만 남고, 0020 전 로그인을 받아 주는 데 씀)
// 여기서는 로그인 시작 · 끝내기 · 목록과 기록(login_logs, 0020 · ops_login_failures, 0019)을 맡는다

// 토큰이 왜 끝났는지 → 화면 안내 (requireAuth 401 · 실시간 연결 거절)
export const SESSION_OVER = {
  replaced: { code: 'SESSION_REPLACED', message: '다른 기기에서 같은 계정으로 로그인해서 로그아웃되었어요. (PC 1대 · 모바일 1대까지)' },
  forced: { code: 'SESSION_FORCED', message: '관리자가 로그아웃시켰어요. 다시 로그인해 주세요.' },
  ended: { code: 'SESSION_ENDED', message: '로그인이 끝났어요. 다시 로그인해 주세요.' }, // 본인이 로그아웃 (다른 탭 등)
  revoked: { code: 'SESSION_REVOKED', message: '다른 기기에서 이 로그인을 끝냈어요. 다시 로그인해 주세요.' }, // 설정 › 보안 › 로그인된 기기 (2026-12-18)
};

// "로그인 유지"로 들어온 세션은 세션 값 앞에 k 를 붙인다 (2026-12-17). 나머지는 16진수라 겹치지 않음.
// DB 칸을 새로 만들지 않고도 관리자 페이지가 토큰 기간(7일 · 30일)을 구분하게 (admin.sessions)
export const KEEP_SID_PREFIX = 'k';
// 끝낸 자리에 넣는 값 (users.session_id). 로그인으로 만드는 세션 값은 이 글자로 시작하지 않고, "다른 곳 모두"에서도 세지 않음
// (봇 내부 호출 currentSessionId 도 이 값은 쓰지 않음)
const DEAD_SID_PREFIX = 'x';
const deadSid = () => DEAD_SID_PREFIX + randomHex(16);

const quiet = (what) => (err) => console.error(`[session] ${what} 실패`, err);

// 새로 로그인: 세션 값을 새로 만들고(remember: 로그인 유지 → 앞에 k) 로그인 줄을 하나 넣는다.
// 한 계정 PC 1대 · 모바일 1대 (2026-12-18, 종환님 결정): 같은 종류의 예전 로그인은 'replaced' 로 끝냄 (새 기기가 이김). 다른 종류는 그대로
// users.session_id 는 가장 최근 로그인으로 (0020 전 방식 확인 · 봇 내부 호출의 마지막 대안)
// trustedId: 기억된 브라우저로 들어왔거나 들어오면서 기억했으면 그 번호 (기기 관리에서 같은 기기로 묶음)
export async function startSession(userId, { ip = '', userAgent = '', remember = false, trustedId = null } = {}) {
  const sid = (remember ? KEEP_SID_PREFIX : '') + randomHex(16);
  await batch([
    ['UPDATE users SET session_id = ? WHERE id = ?', [sid, userId]],
    [`INSERT INTO login_logs (user_id, session_id, ip, user_agent, last_seen_at, trusted_id) VALUES (?, ?, ?, ?, ${NOW}, ?)`, [userId, sid, ip, String(userAgent).slice(0, 300), trustedId]],
  ]);
  const kind = deviceKind(String(userAgent).slice(0, 300)); // 저장한 글자와 같은 길이로 판단 (목록 · 비교가 같은 결과)
  const [open] = await pool.query('SELECT DISTINCT session_id AS sid, user_agent AS ua FROM login_logs WHERE user_id = ? AND ended_at IS NULL AND session_id <> ?', [userId, sid]);
  for (const o of open) if (deviceKind(o.ua) === kind) await endSession(userId, o.sid, 'replaced');
  // 0020 전 로그인(줄 없음)은 종류를 몰라서 그대로 — 위에서 users.session_id 를 바꿨으니 예전 규칙으로도 이미 무효
  return sid;
}

// 화면에 알릴 이유 (실시간 account:session-ended · 401 code): forced · revoked 는 그대로, 나머지(로그아웃 · 동작 없음 · 브라우저 닫음)는 ended
const publicReason = (reason) => (['forced', 'revoked', 'replaced'].includes(reason) ? reason : 'ended');

// 로그인 하나 끝내기. reason: logout · idle(로그인 유지 중 7일 동안 안 씀) · closed(브라우저 닫음) · revoked(본인이 다른 기기에서) · forced(관리자)
// (토큰 기간이 다 된 것은 여기로 안 옴: 만료된 토큰으로는 /logout 이 누구인지 모름 → 줄은 열린 채로, 목록 · 접속 상태는 기간으로 판단)
// - 그 줄만 닫는다. 0020 전 로그인(줄이 없음)이거나 가장 최근 로그인이면 users.session_id 도 새 무작위 값으로 (비우면 예전 토큰이 통과)
// 반환: 끝냈으면 true, 이미 끝나 있었으면 false
export async function endSession(userId, sid, reason) {
  const [closed] = await pool.query(`UPDATE login_logs SET ended_at = ${NOW}, end_reason = ? WHERE user_id = ? AND session_id = ? AND ended_at IS NULL`, [
    reason,
    userId,
    sid ?? '',
  ]);
  const [rotated] = await pool.query('UPDATE users SET session_id = ? WHERE id = ? AND session_id IS ?', [deadSid(), userId, sid]);
  if (!closed.affectedRows && !rotated.affectedRows) return false;
  // 그 로그인으로 열려 있는 화면들에 바로 알리고 연결도 끊는다 (Realtime.broadcast — 소켓의 tokenSid 가 같은 것만). 다른 기기는 그대로
  getIo().to(`user:${userId}`).emit('account:session-ended', { sid, reason: publicReason(reason) });
  return true;
}

// 그 사람의 열린 로그인을 모두 끝냄 (except: 남길 세션 값 — "다른 곳 모두 로그아웃"에서 지금 브라우저). → 끝낸 개수
export async function endAllSessions(userId, reason, { except = null } = {}) {
  const [rows] = await pool.query('SELECT DISTINCT session_id AS sid FROM login_logs WHERE user_id = ? AND ended_at IS NULL', [userId]);
  const sids = rows.map((r) => r.sid).filter((sid) => sid !== except);
  // 0020 전 로그인(줄 없음)도 끊기게 users.session_id 도 (남길 세션이 아니면)
  const [[u]] = await pool.query('SELECT session_id AS sid FROM users WHERE id = ?', [userId]);
  if (u?.sid && !u.sid.startsWith(DEAD_SID_PREFIX) && u.sid !== except && !sids.includes(u.sid)) sids.push(u.sid);
  let n = 0;
  for (const sid of sids) if (await endSession(userId, sid, reason)) n += 1;
  // 세션 값이 없는 아주 예전 토큰(0015 전)은 users.session_id 가 비어 있을 때만 통과 → 비어 있으면 막아 둠 (남길 세션이 없을 때만)
  if (!except) await pool.query('UPDATE users SET session_id = ? WHERE id = ? AND session_id IS NULL', [deadSid(), userId]);
  return n;
}

// 무효가 된 토큰(sid)이 왜 끝났는지 → 'forced' | 'revoked' | 'replaced'(같은 종류 새 기기) | 'ended'(나머지 · 기록 없음)
export async function sessionOverReason(sid) {
  if (!sid) return 'ended'; // 세션 값이 없는 아주 예전 토큰
  try {
    const [rows] = await pool.query('SELECT end_reason AS reason FROM login_logs WHERE session_id = ?', [sid]);
    const reason = rows[0]?.reason;
    if (reason === 'forced' || reason === 'revoked') return reason;
    if (reason === 'replaced') return 'replaced';
    return 'ended'; // 로그아웃 · 동작 없음 · 브라우저 닫음 · 기록 없음
  } catch {
    return 'ended';
  }
}

// 마지막 활동 갱신 (requireAuth). 5분보다 오래됐을 때만 써서 요청마다 쓰지 않게
const TOUCH_MS = 5 * 60 * 1000;
export function sessionTouchDue(lastSeen) {
  if (!lastSeen) return true;
  const at = new Date(`${String(lastSeen).replace(' ', 'T')}+09:00`).getTime();
  return !Number.isFinite(at) || Date.now() - at > TOUCH_MS;
}
export const touchSession = (userId, sid) =>
  pool.query(`UPDATE login_logs SET last_seen_at = ${NOW} WHERE user_id = ? AND session_id = ? AND ended_at IS NULL`, [userId, sid]).catch(quiet('마지막 활동'));

// ── 설정 › 보안 › 로그인된 기기 (2026-12-18) ──
// 살아 있는 로그인 목록: 끝나지 않았고 토큰 기간(보통 7일, 로그인 유지 30일)이 안 지난 줄 → 기기 · 브라우저 · IP · 처음 · 마지막 활동
//   current: 지금 이 요청의 로그인, online: 지금 화면이 열려 실시간 서버에 붙어 있음 (liveSids)
//   세션 값은 화면에 주지 않음 (줄 번호 id 로 끝내기)
export const TOKEN_DAYS = 7; // 로그인 유지가 아닐 때 토큰 기간 (auth.service signToken 의 7d)
const OPEN_SQL = `ended_at IS NULL AND created_at >= datetime('now', '+9 hours', '-' || (CASE WHEN session_id LIKE '${KEEP_SID_PREFIX}%' THEN ${KEEP_LOGIN_DAYS} ELSE ${TOKEN_DAYS} END) || ' days')`;

export async function listOpenSessions(userId, { currentSid = null, liveSids = new Set() } = {}) {
  const [rows] = await pool.query(
    `SELECT id, session_id AS sid, ip, user_agent AS ua, created_at AS createdAt, COALESCE(last_seen_at, created_at) AS lastSeenAt, trusted_id AS trustId
       FROM login_logs WHERE user_id = ? AND ${OPEN_SQL}
      ORDER BY (session_id = ?) DESC, COALESCE(last_seen_at, created_at) DESC`,
    [userId, currentSid ?? ''],
  );
  return rows.map(({ sid, ua, ...r }) => ({
    ...r,
    kind: deviceKind(ua),
    device: deviceLabel(ua),
    keep: sid.startsWith(KEEP_SID_PREFIX),
    current: sid === currentSid,
    online: liveSids.has(sid),
  }));
}

// 이 로그인과 기억된 브라우저를 잇기 (기억표를 가진 화면이 하루 한 번 "아직 써요"를 보낼 때 — 예전에 들어온 로그인도 묶이게)
export const linkSessionTrust = (userId, sid, trustedId) =>
  pool.query('UPDATE login_logs SET trusted_id = ? WHERE user_id = ? AND session_id = ? AND trusted_id IS NULL', [trustedId, userId, sid]).catch(quiet('기기 묶기'));

// 줄 번호 → 내 로그인이면 세션 값 (남의 것 · 끝난 것은 null)
export async function openSessionSid(userId, id) {
  const [[row]] = await pool.query(`SELECT session_id AS sid FROM login_logs WHERE id = ? AND user_id = ? AND ${OPEN_SQL}`, [id, userId]);
  return row?.sid ?? null;
}

// 로그인 실패 한 번. locked: 이번 실패로 시도 횟수를 다 써서 잠김 (잠긴 동안의 시도는 남기지 않음 — 계속 두드려 DB 를 채우지 못하게)
// 아이디 칸에 비밀번호를 잘못 넣는 사람도 있어서, 아이디 모양이 아니면 글자를 남기지 않는다
export async function recordLoginFailure({ username, ip, locked }) {
  const typed = String(username ?? '').trim();
  const looksLikeId = /^[a-z0-9_]{1,20}$/i.test(typed);
  try {
    const [rows] = looksLikeId ? await pool.query("SELECT id FROM users WHERE lower(username) = lower(?) AND role <> 'bot'", [typed]) : [[]];
    const reason = locked ? 'blocked' : rows[0] ? 'wrong_password' : 'no_user';
    await pool.query('INSERT INTO ops_login_failures (username, ip, reason) VALUES (?, ?, ?)', [looksLikeId ? typed.toLowerCase() : '(아이디 모양이 아님)', ip, reason]);
  } catch (err) {
    quiet('로그인 실패 기록')(err);
  }
}
