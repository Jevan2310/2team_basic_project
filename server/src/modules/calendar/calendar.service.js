import { pool } from '../../db.js';
import { MAX_EVENTS_PER_USER, badRequest, checkRange, cleanEvent } from './calendar.rules.js';

// 캘린더 "내 일정" 다루기. 화면(REST, calendar.routes.js)과 나중에 AI 봇이 같은 함수를 쓴다.
// 모든 함수는 "누구의 일정인지(userId)"를 받고, 그 사람 것만 읽고 고친다 → 봇도 묻는 사람 권한을 넘지 못함
//   listEvents(userId, from, to)          → [event]
//   getEvent(userId, id)                  → event | null
//   createEvent(userId, input)            → event
//   updateEvent(userId, id, input)        → event (없거나 남의 것이면 404)
//   deleteEvent(userId, id)               → true  (없거나 남의 것이면 404)
// event = { id, title, date, endDate, allDay, start, end, color, memo, updatedAt }
// input = { title, date, allDay, endDate | start, end, color, memo } (calendar.rules.js 의 cleanEvent 가 확인)

const SELECT = `SELECT id, title, DATE_FORMAT(start_date, '%Y-%m-%d') AS date, DATE_FORMAT(end_date, '%Y-%m-%d') AS endDate,
  all_day AS allDay, start_time AS start, end_time AS end, color, memo, updated_at AS updatedAt FROM calendar_events`;
const shape = (row) => ({ ...row, allDay: Boolean(row.allDay) });
export const notFound = () => Object.assign(new Error('없는 일정이에요.'), { status: 404 });

export async function listEvents(userId, from, to) {
  checkRange(from, to);
  const [rows] = await pool.query(
    `${SELECT} WHERE user_id = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date, all_day DESC, start_time, id LIMIT 2000`,
    [userId, to, from],
  );
  return rows.map(shape);
}

export async function getEvent(userId, id) {
  const [[row]] = await pool.query(`${SELECT} WHERE id = ? AND user_id = ?`, [id, userId]);
  return row ? shape(row) : null;
}

export async function createEvent(userId, input) {
  const v = cleanEvent(input);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [userId]);
  if (n >= MAX_EVENTS_PER_USER) throw badRequest(`일정은 한 사람당 ${MAX_EVENTS_PER_USER}개까지예요.`);
  const [r] = await pool.query(
    'INSERT INTO calendar_events (user_id, title, start_date, end_date, all_day, start_time, end_time, color, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo],
  );
  return getEvent(userId, r.insertId);
}

export async function updateEvent(userId, id, input) {
  const v = cleanEvent(input);
  const [r] = await pool.query(
    'UPDATE calendar_events SET title = ?, start_date = ?, end_date = ?, all_day = ?, start_time = ?, end_time = ?, color = ?, memo = ? WHERE id = ? AND user_id = ?',
    [v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo, id, userId],
  );
  if (r.affectedRows === 0) throw notFound();
  return getEvent(userId, id);
}

export async function deleteEvent(userId, id) {
  const [r] = await pool.query('DELETE FROM calendar_events WHERE id = ? AND user_id = ?', [id, userId]);
  if (r.affectedRows === 0) throw notFound();
  return true;
}
