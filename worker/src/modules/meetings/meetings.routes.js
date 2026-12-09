import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { notFound } from './meetings.rules.js';
import {
  listRooms,
  createRoom,
  updateRoom,
  deleteRoom,
  listDay,
  listMine,
  freeTimes,
  getBooking,
  createBooking,
  updateBooking,
  cancelBooking,
  leaveBooking,
} from './meetings.service.js';

// /api/meetings — 회의실 예약 (실제 저장). 실제 처리는 meetings.service.js
//   GET    /rooms                → { rooms, canManage }   회의실 (open=false 는 잠시 닫음)
//   POST   /rooms                → 201 { room }           관리자 { name, location, capacity, equipment, open }
//   PATCH  /rooms/:id            → { room }               관리자 (전체를 다시 보냄)
//   DELETE /rooms/:id            → { ok }                 관리자, 앞으로 예약이 있으면 409
//   GET    /?date=YYYY-MM-DD     → { bookings }           그날 모든 회의실 예약 (시간표)
//   GET    /mine?from=&to=       → { bookings }           내가 예약했거나 초대받은 것 (62일까지)
//   GET    /free?date=           → { rooms: [{ room, free: [[start, end]] }] }  그날 회의실마다 빈 시간
//   GET    /:id                  → { booking }
//   POST   /                     → 201 { bookings, skipped }  { roomId, date, start, end, title, memo, attendees: [userId], repeatWeeks, skipTaken }
//                                  겹치면 409 { code: 'taken' } — skipTaken: true 면 겹치는 주만 빼고
//   PATCH  /:id                  → { booking }            예약한 사람·관리자, 이 예약 하나만 (반복은 그대로)
//   DELETE /:id?series=1         → { cancelled }          예약한 사람·관리자. series=1: 이 예약부터 뒤의 반복까지
//   DELETE /:id/attend           → { ok }                 초대받은 사람이 참석 빠지기
const router = new Hono();
router.use(requireAuth);

const idOf = (c) => {
  const id = toId(c.req.param('id'));
  if (!id) throw notFound();
  return id;
};
const roomIdOf = (c) => {
  const id = toId(c.req.param('id'));
  if (!id) throw notFound('회의실');
  return id;
};
const body = (c) => c.req.json().catch(() => ({}));
const user = (c) => c.get('user');

router.get('/rooms', async (c) => c.json(await listRooms(user(c))));
router.post('/rooms', async (c) => c.json({ room: await createRoom(user(c), await body(c)) }, 201));
router.patch('/rooms/:id', async (c) => c.json({ room: await updateRoom(user(c), roomIdOf(c), await body(c)) }));
router.delete('/rooms/:id', async (c) => {
  await deleteRoom(user(c), roomIdOf(c));
  return c.json({ ok: true });
});

router.get('/', async (c) => c.json({ bookings: await listDay(user(c), c.req.query('date')) }));
router.get('/mine', async (c) => c.json({ bookings: await listMine(user(c), c.req.query('from'), c.req.query('to')) }));
router.get('/free', async (c) => c.json({ rooms: await freeTimes(user(c), c.req.query('date')) }));
router.get('/:id', async (c) => c.json({ booking: await getBooking(user(c), idOf(c)) }));
router.post('/', async (c) => {
  const input = await body(c);
  return c.json(await createBooking(user(c), input, { skipTaken: input.skipTaken === true }), 201);
});
router.patch('/:id', async (c) => c.json({ booking: await updateBooking(user(c), idOf(c), await body(c)) }));
router.delete('/:id/attend', async (c) => {
  await leaveBooking(user(c), idOf(c));
  return c.json({ ok: true });
});
router.delete('/:id', async (c) => c.json(await cancelBooking(user(c), idOf(c), { series: c.req.query('series') === '1' })));

export default router;
