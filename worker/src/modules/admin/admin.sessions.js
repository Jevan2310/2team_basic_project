import { pool } from '../../lib/db.js';
import { activeUserIds } from '../../realtime/io.js';
import { deviceLabel } from '../../lib/userAgent.js';
import { KEEP_SID_PREFIX, TOKEN_DAYS } from '../auth/session.service.js';
import { KEEP_LOGIN_DAYS } from '../auth/auth.service.js';

// 관리자 페이지 '사용자' 탭 (관리자 이상, 2026-12-17) — 누가 접속 중인지 · 마지막 로그인 · 한 사람의 로그인 기록
// 상태 state
//   online     접속 중 — 화면이 열려 실시간 서버에 붙어 있음
//   signed_in  로그인됨 — 로그아웃하지 않았지만 지금 열린 화면은 없음 (브라우저를 그냥 닫은 경우 등)
//   out        로그아웃 — 끝난 로그인이거나 토큰 기간이 지남 (보통 7일, "로그인 유지"면 30일)
//   unknown    기록 없음 — 최근 90일에 로그인한 기록이 없음 (이 기능이 생기기 전 로그인 포함)
// 로그인 유지 세션인지 (세션 값이 k 로 시작, session.service startSession). SQL 안의 글자라 값을 바로 넣음 — 우리가 정한 상수뿐
const KEEP = (col) => `(${col} LIKE '${KEEP_SID_PREFIX}%')`;

const LAST_LOGIN = `LEFT JOIN login_logs l ON l.id = (SELECT MAX(id) FROM login_logs WHERE user_id = u.id)`;
// 중복 로그인 허용 (0029, 2026-12-18): 로그인이 여러 개일 수 있어서 "로그인됨"은 끝나지 않고 기간이 남은 로그인이 하나라도 있으면.
//   openCount: 그런 로그인 수 (마지막 로그인이 끝났어도 다른 기기 로그인이 살아 있을 수 있음)
const FIELDS = `u.id, u.username, u.nickname, u.department, u.role, u.title, u.avatar_url AS avatarUrl,
  l.created_at AS lastLoginAt, l.ip AS lastIp, l.user_agent AS ua, l.ended_at AS endedAt, l.end_reason AS endReason,
  (SELECT COUNT(*) FROM login_logs o WHERE o.user_id = u.id AND o.ended_at IS NULL
     AND o.created_at >= datetime('now', '+9 hours', '-' || (CASE WHEN ${KEEP('o.session_id')} THEN ${KEEP_LOGIN_DAYS} ELSE ${TOKEN_DAYS} END) || ' days')) AS openCount`;

function toPerson({ ua, openCount, ...u }, online) {
  const state = online ? 'online' : !u.lastLoginAt ? 'unknown' : Number(openCount) > 0 ? 'signed_in' : 'out';
  return { ...u, lastDevice: deviceLabel(ua), state, openCount: Number(openCount) };
}

// 실시간 서버가 잠깐 답을 못 해도 목록은 보이게 (onlineKnown: false 면 화면이 안내)
async function online() {
  try {
    return { ids: new Set(await activeUserIds()), known: true };
  } catch (err) {
    console.error('[admin] 접속자 확인 실패', err);
    return { ids: new Set(), known: false };
  }
}

export async function listSessions() {
  const [[rows], on] = await Promise.all([
    pool.query(`SELECT ${FIELDS} FROM users u ${LAST_LOGIN} WHERE u.role <> 'bot' ORDER BY u.department IS NULL, u.department, u.nickname`),
    online(),
  ]);
  return { users: rows.map((u) => toPerson(u, on.ids.has(u.id))), onlineKnown: on.known };
}

// 한 사람: 지금 상태 + 최근 로그인 성공 · 실패를 시각 순으로 (최근 30개. 더 보려면 '로그' 탭 → 로그인)
export async function personSessions(userId, limit = 30) {
  const [rows] = await pool.query(`SELECT ${FIELDS} FROM users u ${LAST_LOGIN} WHERE u.id = ? AND u.role <> 'bot'`, [userId]);
  if (!rows[0]) return null;
  const on = await online();
  const [logs] = await pool.query(
    // n: 같은 초에 여러 번이면 번호 순 ('f9' 와 'f10' 은 글자로 비교하면 순서가 뒤집힘)
    `SELECT * FROM (
       SELECT 's' || id AS id, id AS n, created_at AS at, 'ok' AS result, ip, user_agent AS ua, ended_at AS endedAt, end_reason AS endReason, ${KEEP('session_id')} AS keep FROM login_logs WHERE user_id = ?
       UNION ALL
       SELECT 'f' || id, id, created_at, reason, ip, '', NULL, NULL, 0 FROM ops_login_failures WHERE lower(username) = lower(?)
     ) ORDER BY at DESC, n DESC LIMIT ?`,
    [userId, rows[0].username, limit],
  );
  return { user: toPerson(rows[0], on.ids.has(userId)), onlineKnown: on.known, logs: logs.map(({ ua, n: _n, keep, ...l }) => ({ ...l, device: deviceLabel(ua), keep: Boolean(keep) })) };
}
