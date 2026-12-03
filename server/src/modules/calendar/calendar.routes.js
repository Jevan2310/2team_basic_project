import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { listEvents, createEvent, updateEvent, deleteEvent, notFound } from './calendar.service.js';

// /api/calendar — TeamTalk 캘린더의 "내 일정" (지금은 본인만 봄). 실제 처리는 calendar.service.js
//   GET    /events?from=YYYY-MM-DD&to=YYYY-MM-DD   그 기간에 걸친 내 일정
//   POST   /events          { title, date, endDate, allDay, start, end, color, memo } → 201 { event }
//   PATCH  /events/:id      같은 모양 (전체를 다시 보냄) → { event }
//   DELETE /events/:id
const router = Router();
router.use(requireAuth);

const idOf = (req) => {
  const id = toId(req.params.id);
  if (!id) throw notFound();
  return id;
};

router.get('/events', async (req, res) => {
  res.json({ events: await listEvents(req.user.id, req.query.from, req.query.to) });
});

router.post('/events', async (req, res) => {
  res.status(201).json({ event: await createEvent(req.user.id, req.body) });
});

router.patch('/events/:id', async (req, res) => {
  res.json({ event: await updateEvent(req.user.id, idOf(req), req.body) });
});

router.delete('/events/:id', async (req, res) => {
  await deleteEvent(req.user.id, idOf(req));
  res.json({ ok: true });
});

export default router;
