import { pool } from '../../db.js';
import { MAX_EVENTS_PER_USER, badRequest, checkRange, cleanEvent } from './calendar.rules.js';

// 캘린더 일정 다루기. 화면(REST, calendar.routes.js)과 나중에 AI 봇이 같은 함수를 쓴다.
// 모든 함수는 "누가 하는지(userId)"를 받는다 → 봇도 묻는 사람 권한을 넘지 못함
//   listEvents(userId, from, to)          → [event]  내 일정 + 남이 공개한 일정 (같은 부서·전체)
//   getEvent(userId, id)                  → event | null  (내 일정만)
//   createEvent(userId, input)            → event
//   updateEvent(userId, id, input)        → event (없거나 남의 것이면 404)
//   deleteEvent(userId, id)               → true  (없거나 남의 것이면 404)
// event = { id, title, date, endDate, allDay, start, end, color, memo, visibility, owner: { id, nickname, department }, mine, updatedAt }
// input = { title, date, allDay, endDate | start, end, color, memo, visibility } (calendar.rules.js 의 cleanEvent 가 확인)
//
// 공개 범위: private = 만든 사람만 / dept = 만든 사람과 지금 같은 부서인 사람 / all = 모두. 고치기·지우기는 언제나 만든 사람만

const SELECT = `SELECT e.id, e.title, DATE_FORMAT(e.start_date, '%Y-%m-%d') AS date, DATE_FORMAT(e.end_date, '%Y-%m-%d') AS endDate,
  e.all_day AS allDay, e.start_time AS start, e.end_time AS end, e.color, e.memo, e.visibility, e.updated_at AS updatedAt,
  o.id AS ownerId, o.nickname AS ownerName, o.department AS ownerDept
  FROM calendar_events e JOIN users o ON o.id = e.user_id`;
const shape = (row, userId) => {
  const { ownerId, ownerName, ownerDept, ...rest } = row;
  const mine = ownerId === userId;
  return { ...rest, allDay: Boolean(rest.allDay), owner: { id: ownerId, nickname: ownerName, department: ownerDept }, mine };
};
export const notFound = () => Object.assign(new Error('없는 일정이에요.'), { status: 404 });

async function departmentOf(userId) {
  const [[row]] = await pool.query('SELECT department FROM users WHERE id = ?', [userId]);
  return row?.department ?? null;
}

export async function listEvents(userId, from, to) {
  checkRange(from, to);
  const dept = await departmentOf(userId);
  const [rows] = await pool.query(
    `${SELECT}
     WHERE e.start_date <= ? AND e.end_date >= ?
       AND (e.user_id = ? OR e.visibility = 'all' OR (e.visibility = 'dept' AND ? IS NOT NULL AND o.department = ?))
     ORDER BY e.start_date, e.all_day DESC, e.start_time, e.id LIMIT 2000`,
    [to, from, userId, dept, dept],
  );
  return rows.map((r) => shape(r, userId));
}

export async function getEvent(userId, id) {
  const [[row]] = await pool.query(`${SELECT} WHERE e.id = ? AND e.user_id = ?`, [id, userId]);
  return row ? shape(row, userId) : null;
}

async function checkDept(userId, v) {
  if (v.visibility === 'dept' && !(await departmentOf(userId))) throw badRequest('부서가 없어서 부서 공개를 쓸 수 없어요. 프로필에서 부서를 고르거나 다른 공개 범위를 골라 주세요.');
}

export async function createEvent(userId, input) {
  const v = cleanEvent(input);
  await checkDept(userId, v);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [userId]);
  if (n >= MAX_EVENTS_PER_USER) throw badRequest(`일정은 한 사람당 ${MAX_EVENTS_PER_USER}개까지예요.`);
  const [r] = await pool.query(
    'INSERT INTO calendar_events (user_id, title, start_date, end_date, all_day, start_time, end_time, color, memo, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo, v.visibility],
  );
  return getEvent(userId, r.insertId);
}

export async function updateEvent(userId, id, input) {
  const v = cleanEvent(input);
  await checkDept(userId, v);
  const [r] = await pool.query(
    'UPDATE calendar_events SET title = ?, start_date = ?, end_date = ?, all_day = ?, start_time = ?, end_time = ?, color = ?, memo = ?, visibility = ? WHERE id = ? AND user_id = ?',
    [v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo, v.visibility, id, userId],
  );
  if (r.affectedRows === 0) throw notFound();
  return getEvent(userId, id);
}

export async function deleteEvent(userId, id) {
  const [r] = await pool.query('DELETE FROM calendar_events WHERE id = ? AND user_id = ?', [id, userId]);
  if (r.affectedRows === 0) throw notFound();
  return true;
}
