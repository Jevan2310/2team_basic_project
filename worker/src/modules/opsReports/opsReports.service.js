import { pool } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';

// 문제 신고 (2026-12-18) — 사용자가 설정 › 문제 신고에서 보내고, 관리자가 대시보드 '오류 신고'에서 처리 (ops_reports, 0019 · 0028)
//   상태: new 확인 전 → doing 처리 중 → done 처리 완료. 관리자는 처리할 때마다 답변을 적고, 보낸 사람은 설정에서 답변을 봄
//   처리 완료 → 보낸 사람에게 실시간 알림(ops-report:done) + 설정 목록에 '새 답변' (reply_unread = 1)
export const REPORT_PAGES = ['홈', '드라이브', '채팅', '결재', '공문', '공지', '캘린더', '회의실', '주간보고', '설정', '기타'];
export const HANDLE_STATES = { doing: '처리 중', done: '처리 완료' };
export const TITLE_MAX = 60;
export const BODY_MAX = 1000;
export const REPLY_MAX = 500;
const DAILY_LIMIT = 10; // 한 사람이 하루에 보낼 수 있는 신고 수

const fail = (status, message) => ({ status, message });

// 보내기 → { id } 또는 { status, message }
export async function sendReport(user, { page, title, body } = {}) {
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  if (!t) return fail(400, '제목을 적어 주세요.');
  if (t.length > TITLE_MAX) return fail(400, `제목은 ${TITLE_MAX}자까지예요.`);
  if (b.length > BODY_MAX) return fail(400, `내용은 ${BODY_MAX}자까지예요.`);
  const p = REPORT_PAGES.includes(page) ? page : '기타';
  const [[today]] = await pool.query(
    "SELECT COUNT(*) AS n FROM ops_reports WHERE user_id = ? AND created_at >= date('now', '+9 hours')",
    [user.id],
  );
  if (Number(today.n) >= DAILY_LIMIT) return fail(429, '오늘은 신고를 더 보낼 수 없어요. 내일 다시 보내 주세요.');
  const [res] = await pool.query(
    'INSERT INTO ops_reports (user_id, user_name, page, title, body) VALUES (?, ?, ?, ?, ?)',
    [user.id, user.nickname ?? user.username, p, t, b],
  );
  return { id: res.insertId };
}

// 내가 보낸 신고 (최근 30개) + 안 본 답변 수
export async function listMine(userId) {
  const [rows] = await pool.query(
    `SELECT id, created_at AS at, page, title, body, state, reply, handled_at AS handledAt, reply_unread AS unread
       FROM ops_reports WHERE user_id = ? ORDER BY id DESC LIMIT 30`,
    [userId],
  );
  return { reports: rows.map((r) => ({ ...r, unread: Boolean(r.unread) })), unread: rows.filter((r) => r.unread).length };
}

export async function unreadCount(userId) {
  const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM ops_reports WHERE user_id = ? AND reply_unread = 1', [userId]);
  return Number(r.n);
}

// 설정 › 문제 신고를 열면 '새 답변' 표시를 지움
export async function markRead(userId) {
  await pool.query('UPDATE ops_reports SET reply_unread = 0 WHERE user_id = ? AND reply_unread = 1', [userId]);
}

// 관리자 '처리하기' → 처리한 신고 또는 { status, message }. 처리 완료된 것은 다시 못 바꿈
export async function handleReport(id, admin, state, reply) {
  if (!HANDLE_STATES[state]) return fail(400, '처리 중 · 처리 완료 중에서 골라 주세요.');
  const text = String(reply ?? '').trim();
  if (!text) return fail(400, '답변을 적어 주세요.');
  if (text.length > REPLY_MAX) return fail(400, `답변은 ${REPLY_MAX}자까지예요.`);
  const [[row]] = await pool.query("SELECT id, user_id AS userId, user_name AS who, title FROM ops_reports WHERE id = ? AND state <> 'done'", [id]);
  if (!row) return fail(409, '없거나 이미 처리 완료한 신고예요.');
  const [res] = await pool.query(
    `UPDATE ops_reports SET state = ?, reply = ?, reply_unread = ?, handled_by = ?, handled_at = datetime('now', '+9 hours')
      WHERE id = ? AND state <> 'done'`,
    [state, text, state === 'done' ? 1 : 0, admin.id, id],
  );
  if (!res.affectedRows) return fail(409, '없거나 이미 처리 완료한 신고예요.');
  if (state === 'done' && row.userId) {
    getIo().to(`user:${row.userId}`).emit('ops-report:done', { id, title: row.title, reply: text, by: { id: admin.id, nickname: admin.nickname } });
  }
  return { report: row, text };
}
