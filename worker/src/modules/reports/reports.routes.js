import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { notFound } from './reports.rules.js';
import { overview, getReport, history, saveMine, unsubmit, check, remind, activity } from './reports.service.js';
import { aiDraft } from './reports.ai.js';

// /api/reports — 주간보고 (실제 저장). 실제 처리는 reports.service.js · AI 초안은 reports.ai.js
//   GET  /?week=&department=     → 그 주 내 보고 + 부서 제출 현황 { week, thisWeek, deadline, closed, mine, lastNext, team, departments }
//   GET  /activity?week=         → 그 주 내 회의·일정·결재·공지 + 지난주 "다음 주 할 일"
//   POST /draft?week=            → { done, next }  봇이 쓴 초안 (저장하지 않음)  { done, next } 지금 적어 둔 글
//   PUT  /week/:week             → { report }      내 보고 저장 { done, next, issue, submit }
//   GET  /user/:id               → { reports }     그 사람 최근 보고 (볼 수 있는 것만)
//   POST /remind                 → { sent }        { week, department } 안 낸 사람에게 다시 알리기 (팀장·관리자, 10분에 한 번)
//   GET  /:id                    → { report }
//   POST /:id/unsubmit           → { report }      제출 취소 (확인 전)
//   POST /:id/check              → { report }      { feedback } 확인 + 한 줄 의견 (같은 부서 팀장·관리자)
const router = new Hono();
router.use(requireAuth);

const idOf = (c) => {
  const id = toId(c.req.param('id'));
  if (!id) throw notFound();
  return id;
};
const body = (c) => c.req.json().catch(() => ({}));
const me = (c) => c.get('user');

router.get('/', async (c) => c.json(await overview(me(c), { week: c.req.query('week'), department: c.req.query('department') })));
router.get('/activity', async (c) => c.json(await activity(me(c), c.req.query('week'))));
router.post('/draft', async (c) => c.json(await aiDraft(me(c), c.req.query('week'), await body(c))));
router.put('/week/:week', async (c) => {
  const input = await body(c);
  return c.json({ report: await saveMine(me(c), c.req.param('week'), input, { submit: input.submit === true }) });
});
router.get('/user/:id', async (c) => c.json({ reports: await history(me(c), idOf(c)) }));
router.post('/remind', async (c) => c.json(await remind(me(c), await body(c))));
router.get('/:id', async (c) => c.json({ report: await getReport(me(c), idOf(c)) }));
router.post('/:id/unsubmit', async (c) => c.json({ report: await unsubmit(me(c), idOf(c)) }));
router.post('/:id/check', async (c) => c.json({ report: await check(me(c), idOf(c), await body(c)) }));

export default router;
