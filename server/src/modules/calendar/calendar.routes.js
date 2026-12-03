import { Router } from 'express';
import { pool } from '../../db.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { STICKERS, MAX_EVENTS_PER_USER, badRequest, isDate, checkRange, cleanEvent } from './calendar.rules.js';

// /api/calendar — TeamTalk 캘린더의 "내 일정"과 "날짜 스티커" (지금은 본인만 봄)
//   GET    /events?from=YYYY-MM-DD&to=YYYY-MM-DD   그 기간에 걸친 내 일정
//   POST   /events          { title, date, endDate, allDay, start, end, color, memo } → 201 { event }
//   PATCH  /events/:id      같은 모양 (전체를 다시 보냄) → { event }
//   DELETE /events/:id
//   GET    /stickers?from&to                      → { stickers: [{ date, sticker }] }
//   PUT    /stickers/:date  { sticker }  (정해진 이모지만)
//   DELETE /stickers/:date
const router = Router();
router.use(requireAuth);

const SELECT = `SELECT id, title, DATE_FORMAT(start_date, '%Y-%m-%d') AS date, DATE_FORMAT(end_date, '%Y-%m-%d') AS endDate,
  all_day AS allDay, start_time AS start, end_time AS end, color, memo, updated_at AS updatedAt FROM calendar_events`;
const shape = (row) => ({ ...row, allDay: Boolean(row.allDay) });

async function findMine(userId, id) {
  const [[row]] = await pool.query(`${SELECT} WHERE id = ? AND user_id = ?`, [id, userId]);
  return row ? shape(row) : null;
}
const notFound = () => Object.assign(new Error('없는 일정이에요.'), { status: 404 });

router.get('/events', async (req, res) => {
  const { from, to } = req.query;
  checkRange(from, to);
  const [rows] = await pool.query(
    `${SELECT} WHERE user_id = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date, all_day DESC, start_time, id LIMIT 2000`,
    [req.user.id, to, from],
  );
  res.json({ events: rows.map(shape) });
});

router.post('/events', async (req, res) => {
  const v = cleanEvent(req.body);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [req.user.id]);
  if (n >= MAX_EVENTS_PER_USER) throw badRequest(`일정은 한 사람당 ${MAX_EVENTS_PER_USER}개까지예요.`);
  const [r] = await pool.query(
    'INSERT INTO calendar_events (user_id, title, start_date, end_date, all_day, start_time, end_time, color, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [req.user.id, v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo],
  );
  res.status(201).json({ event: await findMine(req.user.id, r.insertId) });
});

router.patch('/events/:id', async (req, res) => {
  const id = toId(req.params.id);
  if (!id) throw notFound();
  const v = cleanEvent(req.body);
  const [r] = await pool.query(
    'UPDATE calendar_events SET title = ?, start_date = ?, end_date = ?, all_day = ?, start_time = ?, end_time = ?, color = ?, memo = ? WHERE id = ? AND user_id = ?',
    [v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo, id, req.user.id],
  );
  if (r.affectedRows === 0) throw notFound();
  res.json({ event: await findMine(req.user.id, id) });
});

router.delete('/events/:id', async (req, res) => {
  const id = toId(req.params.id);
  const [r] = id ? await pool.query('DELETE FROM calendar_events WHERE id = ? AND user_id = ?', [id, req.user.id]) : [{ affectedRows: 0 }];
  if (r.affectedRows === 0) throw notFound();
  res.json({ ok: true });
});

router.get('/stickers', async (req, res) => {
  const { from, to } = req.query;
  checkRange(from, to);
  const [rows] = await pool.query(
    "SELECT DATE_FORMAT(day, '%Y-%m-%d') AS date, sticker FROM calendar_stickers WHERE user_id = ? AND day BETWEEN ? AND ?",
    [req.user.id, from, to],
  );
  res.json({ stickers: rows });
});

router.put('/stickers/:date', async (req, res) => {
  const { date } = req.params;
  if (!isDate(date)) throw badRequest('날짜는 YYYY-MM-DD 로 보내 주세요.');
  const sticker = req.body?.sticker;
  if (!STICKERS.includes(sticker)) throw badRequest('정해진 스티커 중에서 골라 주세요.');
  await pool.query('INSERT INTO calendar_stickers (user_id, day, sticker) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE sticker = VALUES(sticker)', [
    req.user.id,
    date,
    sticker,
  ]);
  res.json({ date, sticker });
});

router.delete('/stickers/:date', async (req, res) => {
  const { date } = req.params;
  if (!isDate(date)) throw badRequest('날짜는 YYYY-MM-DD 로 보내 주세요.');
  await pool.query('DELETE FROM calendar_stickers WHERE user_id = ? AND day = ?', [req.user.id, date]);
  res.json({ ok: true });
});

export default router;
