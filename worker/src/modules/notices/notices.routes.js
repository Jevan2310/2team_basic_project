import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { listNotices, listNoticeEvents, getNotice, createNotice, updateNotice, deleteNotice, markRead, setStar, remindUnread, notFound } from './notices.service.js';

// /api/notices — 공지 (실제 저장). 실제 처리는 notices.service.js
//   GET    /?q=&offset=&limit= → { notices, total, unread, canWrite: { all, departments } }  q: 제목·내용·쓴 사람 검색, limit 1~100 (기본 100)
//   GET    /events?from=&to= → { events }  캘린더용: 그 기간에 일시가 있는 공지 (내가 대상·내가 쓴 것, 62일까지)
//   GET    /:id              → { notice }  (고칠 수 있으면 readers: { read, unread })
//   POST   /                 → 201 { notice }   { scope: 'all'|'department', department?, title, body, must, pinned, fileIds, eventDate?, eventStart?, eventEnd? }
//   PATCH  /:id              → { notice }       (전체를 다시 보냄)
//   DELETE /:id              → { ok }
//   POST   /:id/read         → { ok }           공지를 열면
//   POST   /:id/remind       → { sent }         안 읽은 사람에게 다시 알림 (10분에 한 번)
//   PUT    /:id/star         → { starred }      { on: true|false } 내 ★ 중요 표시 (나만 보임)
const router = new Hono();
router.use(requireAuth);

const idOf = (c) => {
  const id = toId(c.req.param('id'));
  if (!id) throw notFound();
  return id;
};
const body = (c) => c.req.json().catch(() => ({}));

router.get('/', async (c) => c.json(await listNotices(c.get('user'), { q: c.req.query('q'), offset: c.req.query('offset'), limit: c.req.query('limit') })));
router.get('/events', async (c) => c.json({ events: await listNoticeEvents(c.get('user'), c.req.query('from'), c.req.query('to')) })); // /:id 보다 먼저
router.get('/:id', async (c) => c.json({ notice: await getNotice(c.get('user'), idOf(c)) }));
router.post('/', async (c) => c.json({ notice: await createNotice(c.get('user'), await body(c)) }, 201));
router.patch('/:id', async (c) => c.json({ notice: await updateNotice(c.get('user'), idOf(c), await body(c)) }));
router.delete('/:id', async (c) => {
  await deleteNotice(c.get('user'), idOf(c));
  return c.json({ ok: true });
});
router.post('/:id/read', async (c) => {
  await markRead(c.get('user'), idOf(c));
  return c.json({ ok: true });
});
router.put('/:id/star', async (c) => c.json({ starred: await setStar(c.get('user'), idOf(c), Boolean((await body(c)).on)) }));
router.post('/:id/remind', async (c) => c.json(await remindUnread(c.get('user'), idOf(c))));

export default router;
