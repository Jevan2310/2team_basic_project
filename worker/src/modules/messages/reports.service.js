import { pool } from '../../lib/db.js';

// 채팅 신고 (2026-12-18) — 메시지 메뉴 '신고' → ops_chat_flags(kind = 'report', 0019 · 0021)
//   관리자는 대시보드 '채팅에서 확인할 것'에서 보고 '처리 완료'를 누른다 (admin.ops.js)
//   신고한 사람은 관리자에게만 보이고, 메시지를 쓴 사람에게는 알리지 않는다. 메시지는 자동으로 가리지 않는다
export const REPORT_REASONS = {
  abuse: '욕설 · 비하',
  harass: '괴롭힘',
  privacy: '개인정보 노출',
  spam: '스팸 · 광고',
  other: '기타',
};
export const REPORT_DETAIL_MAX = 200;
const EXCERPT_MAX = 500;
const DAILY_LIMIT = 20; // 한 사람이 하루에 보낼 수 있는 신고 수 (장난 · 실수 막기)
const REPORTABLE_TYPES = new Set(['text', 'file', 'folder', 'card']);

// 신고할 때의 메시지 글 (파일 · 폴더는 이름, 업무 카드는 제목)
async function excerptOf(m) {
  if (m.type === 'text') return String(m.content ?? '').slice(0, EXCERPT_MAX);
  let meta = {};
  try {
    meta = m.metadata ? JSON.parse(m.metadata) : {};
  } catch {
    meta = {};
  }
  let name = meta.title ?? m.content ?? '';
  if (m.type === 'file' && meta.fileId) {
    const [[f]] = await pool.query('SELECT original_name AS name FROM files WHERE id = ?', [meta.fileId]);
    name = f?.name ?? '(지운 파일)';
  }
  if (m.type === 'folder' && meta.folderId) {
    const [[f]] = await pool.query('SELECT name FROM folders WHERE id = ?', [meta.folderId]);
    name = f?.name ?? '(지운 폴더)';
  }
  const label = { file: '파일', folder: '폴더', card: '업무 카드' }[m.type];
  return `[${label}] ${name}`.slice(0, EXCERPT_MAX);
}

// → { ok: true } 또는 { status, message }
export async function reportMessage({ roomId, messageId, reporterId, reason, detail }) {
  const label = REPORT_REASONS[reason];
  if (!label) return { status: 400, message: '신고 사유를 골라 주세요.' };
  const note = String(detail ?? '').trim().slice(0, REPORT_DETAIL_MAX);
  if (reason === 'other' && !note) return { status: 400, message: '기타를 고르면 사유를 적어 주세요.' };

  const [[m]] = await pool.query(
    `SELECT m.id, m.room_id AS roomId, m.user_id AS userId, m.type, m.content, m.metadata, m.deleted_at AS deletedAt, u.role
       FROM messages m LEFT JOIN users u ON u.id = m.user_id
      WHERE m.id = ? AND m.room_id = ?`,
    [messageId, roomId],
  );
  if (!m) return { status: 404, message: '없는 메시지예요.' };
  if (m.deletedAt) return { status: 400, message: '지운 메시지는 신고할 수 없어요.' };
  if (!m.userId || m.role === 'bot' || !REPORTABLE_TYPES.has(m.type)) return { status: 400, message: '이 메시지는 신고할 수 없어요.' };
  if (m.userId === reporterId) return { status: 400, message: '내 메시지는 신고할 수 없어요.' };

  const [[dup]] = await pool.query("SELECT id FROM ops_chat_flags WHERE kind = 'report' AND message_id = ? AND reporter_id = ?", [m.id, reporterId]);
  if (dup) return { status: 409, message: '이미 신고한 메시지예요.' };
  const [[today]] = await pool.query(
    "SELECT COUNT(*) AS n FROM ops_chat_flags WHERE kind = 'report' AND reporter_id = ? AND created_at >= date('now', '+9 hours')",
    [reporterId],
  );
  if (Number(today.n) >= DAILY_LIMIT) return { status: 429, message: '오늘은 신고를 더 보낼 수 없어요. 관리자에게 직접 알려 주세요.' };

  try {
    await pool.query(
      "INSERT INTO ops_chat_flags (message_id, room_id, user_id, reporter_id, kind, reason, excerpt) VALUES (?, ?, ?, ?, 'report', ?, ?)",
      [m.id, m.roomId, m.userId, reporterId, note ? `${label}: ${note}` : label, await excerptOf(m)],
    );
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) return { status: 409, message: '이미 신고한 메시지예요.' }; // 두 번 빠르게 누른 경우
    throw err;
  }
  return { ok: true };
}

// 관리자 '처리 완료' → 처리한 줄의 요약 (기록 남기기용) 또는 null (없거나 이미 처리됨)
export async function closeFlag(id, adminId) {
  const [[f]] = await pool.query(
    `SELECT f.id, f.kind, f.reason, r.name AS room, u.nickname AS who
       FROM ops_chat_flags f LEFT JOIN rooms r ON r.id = f.room_id LEFT JOIN users u ON u.id = f.user_id
      WHERE f.id = ? AND f.state = 'new'`,
    [id],
  );
  if (!f) return null;
  await pool.query("UPDATE ops_chat_flags SET state = 'done', handled_by = ?, handled_at = datetime('now', '+9 hours') WHERE id = ? AND state = 'new'", [adminId, id]);
  return f;
}
