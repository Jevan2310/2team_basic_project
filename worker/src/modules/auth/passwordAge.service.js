// 비밀번호 90일 변경 알림 (2026-12-15) — 0016 users.password_changed_at
// 강제가 아니라 알림만: 화면이 로그인 뒤 한 번 물어보고 [나중에]도 된다.
// 바꾼 적이 없으면(NULL) 가입일(created_at)부터 센다 → 기존 사용자도 가입일 기준
import { pool, NOW } from '../../lib/db.js';

export const PASSWORD_MAX_AGE_DAYS = 90;

// 비밀번호를 바꾼 직후 부른다 (PUT /api/users/me/password 성공 뒤)
export async function markPasswordChanged(userId) {
  await pool.query(`UPDATE users SET password_changed_at = ${NOW} WHERE id = ?`, [userId]);
}

// → { changedAt, days, due } | null (없는 사람)
//   due: 90일이 지났는지. 봇 · 임시 비밀번호로 들어온 사람(어차피 지금 바꿔야 함)은 false
export async function passwordStatus(userId) {
  const [rows] = await pool.query(
    `SELECT COALESCE(password_changed_at, created_at) AS changedAt,
            CAST(julianday(${NOW}) - julianday(COALESCE(password_changed_at, created_at)) AS INTEGER) AS days,
            role, must_change_password AS mustChange
       FROM users WHERE id = ?`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  const days = Number(row.days ?? 0);
  const due = row.role !== 'bot' && !Number(row.mustChange) && days >= PASSWORD_MAX_AGE_DAYS;
  return { changedAt: row.changedAt, days, due };
}
