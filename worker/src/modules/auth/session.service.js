import { pool, batch, NOW } from '../../lib/db.js';
import { randomHex } from '../../lib/crypto.js';
import { getIo } from '../../realtime/io.js';

// ── 로그인 세션 · 로그인 기록 (2026-12-17, 관리자 페이지 '사용자' 탭) ──
// 한 사람의 세션은 users.session_id 하나 (중복 로그인 막기, 0015). 토큰의 sid 와 다르면 그 토큰은 끝.
// 여기서는 그 값을 바꾸는 일(로그인 · 로그아웃 · 강제 로그아웃)과 기록(login_logs, 0020 · ops_login_failures, 0019)을 맡는다.
//
// 기록은 "있으면 좋은 것"이라 실패해도 로그인 · 로그아웃은 그대로 되게 한다
//   (배포가 DB 마이그레이션보다 먼저 나가서 표가 아직 없어도 로그인이 막히면 안 됨)

// 토큰이 왜 끝났는지 → 화면 안내 (requireAuth 401 · 실시간 연결 거절)
export const SESSION_OVER = {
  replaced: { code: 'SESSION_REPLACED', message: '다른 곳에서 로그인해서 로그아웃되었어요.' },
  forced: { code: 'SESSION_FORCED', message: '관리자가 로그아웃시켰어요. 다시 로그인해 주세요.' },
  ended: { code: 'SESSION_ENDED', message: '로그인이 끝났어요. 다시 로그인해 주세요.' }, // 본인이 로그아웃 (다른 탭 등)
};

// "로그인 유지"로 들어온 세션은 세션 값 앞에 k 를 붙인다 (2026-12-17). 나머지는 16진수라 겹치지 않음.
// DB 칸을 새로 만들지 않고도 관리자 페이지가 토큰 기간(7일 · 30일)을 구분하게 (admin.sessions)
export const KEEP_SID_PREFIX = 'k';

const quiet = (what) => (err) => console.error(`[session] ${what} 실패`, err);

// 새로 로그인: 세션 값을 새로 만들어 저장 (remember: 로그인 유지 → 앞에 k) → 다른 곳의 예전 토큰은 이 순간부터 전부 무효.
// 기록: 아직 열려 있던 예전 로그인은 'replaced' 로 닫고, 새 줄을 넣는다
export async function startSession(userId, { ip = '', userAgent = '', remember = false } = {}) {
  const sid = (remember ? KEEP_SID_PREFIX : '') + randomHex(16);
  await pool.query('UPDATE users SET session_id = ? WHERE id = ?', [sid, userId]);
  await batch([
    [`UPDATE login_logs SET ended_at = ${NOW}, end_reason = 'replaced' WHERE user_id = ? AND ended_at IS NULL`, [userId]],
    ['INSERT INTO login_logs (user_id, session_id, ip, user_agent) VALUES (?, ?, ?, ?)', [userId, sid, ip, String(userAgent).slice(0, 300)]],
  ]).catch(quiet('로그인 기록'));
  return sid;
}

// 세션 끝내기. reason: logout · idle(로그인 유지 중 7일 동안 안 씀, 2026-12-17 전에는 1시간 동작 없음) · closed(브라우저 닫음) (본인) · forced (관리자)
// (토큰 기간이 다 된 것은 여기로 안 옴: 만료된 토큰으로는 /logout 이 누구인지 모름 → 기록은 열린 채로, 접속 상태는 admin.sessions 가 기간으로 판단)
// - 세션 값을 비우지 않고 새 무작위 값으로 바꾼다: 비어 있으면(NULL) sessionMatches 가 예전 토큰을 통과시킴
// - 지금 값이 sid 일 때만 바꾼다(IS 는 NULL 끼리도 같다고 봄): 그사이 새로 로그인했으면 그 로그인은 건드리지 않음
// 반환: 끝냈으면 true, 그사이 세션이 바뀌었으면 false
export async function endSession(userId, sid, reason) {
  const [res] = await pool.query('UPDATE users SET session_id = ? WHERE id = ? AND session_id IS ?', [randomHex(16), userId, sid]);
  if (!res.affectedRows) return false;
  await pool
    .query(`UPDATE login_logs SET ended_at = ${NOW}, end_reason = ? WHERE user_id = ? AND session_id = ? AND ended_at IS NULL`, [reason, userId, sid ?? ''])
    .catch(quiet('로그아웃 기록'));
  // 그 세션으로 열려 있는 화면들에 바로 알리고 연결도 끊는다 (Realtime.broadcast). 새로 로그인한 화면은 sid 가 달라 그대로
  getIo().to(`user:${userId}`).emit('account:session-ended', { sid, reason: reason === 'forced' ? 'forced' : 'ended' });
  return true;
}

// 무효가 된 토큰(sid)이 왜 끝났는지 → 'forced' | 'ended' | 'replaced'(기본, 기록이 없을 때도)
export async function sessionOverReason(sid) {
  if (!sid) return 'replaced';
  try {
    const [rows] = await pool.query('SELECT end_reason AS reason FROM login_logs WHERE session_id = ?', [sid]);
    const reason = rows[0]?.reason;
    if (reason === 'forced') return 'forced';
    return ['logout', 'idle', 'closed'].includes(reason) ? 'ended' : 'replaced';
  } catch {
    return 'replaced';
  }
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
