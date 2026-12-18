import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { sendReport, listMine, unreadCount, markRead } from './opsReports.service.js';

// /api/ops-reports — 문제 신고 (2026-12-18, 설정 › 문제 신고). 관리자 처리는 /api/admin/ops/reports/:id/handle
//   POST /            { page, title, body } → 201 { id }   하루 10건까지
//   GET  /mine        → { reports, unread }                 내가 보낸 신고 (최근 30개) + 안 본 답변 수
//   GET  /unread      → { unread }                          설정 목록의 '새 답변' 표시용
//   POST /mine/read   → { ok }                              안 본 답변을 읽음으로
const router = new Hono();
router.use(requireAuth);

router.post('/', async (c) => {
  const r = await sendReport(c.get('user'), await c.req.json().catch(() => ({})));
  if (!r.id) return c.json({ message: r.message }, r.status);
  return c.json({ id: r.id }, 201);
});
router.get('/mine', async (c) => c.json(await listMine(c.get('user').id)));
router.get('/unread', async (c) => c.json({ unread: await unreadCount(c.get('user').id) }));
router.post('/mine/read', async (c) => {
  await markRead(c.get('user').id);
  return c.json({ ok: true });
});

export default router;
