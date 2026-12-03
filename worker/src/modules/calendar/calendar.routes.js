import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { listEvents, createEvent, updateEvent, deleteEvent, notFound } from './calendar.service.js';

// /api/calendar — TeamTalk 캘린더 일정. 실제 처리는 calendar.service.js
//   GET    /events?from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST   /events          → 201 { event }
//   PATCH  /events/:id      (전체를 다시 보냄) → { event }
//   DELETE /events/:id
const router = new Hono();
router.use(requireAuth);

const idOf = (c) => {
  const id = toId(c.req.param('id'));
  if (!id) throw notFound();
  return id;
};
const body = (c) => c.req.json().catch(() => ({}));

router.get('/events', async (c) => c.json({ events: await listEvents(c.get('user').id, c.req.query('from'), c.req.query('to')) }));
router.post('/events', async (c) => c.json({ event: await createEvent(c.get('user').id, await body(c)) }, 201));
router.patch('/events/:id', async (c) => c.json({ event: await updateEvent(c.get('user').id, idOf(c), await body(c)) }));
router.delete('/events/:id', async (c) => {
  await deleteEvent(c.get('user').id, idOf(c));
  return c.json({ ok: true });
});

export default router;
