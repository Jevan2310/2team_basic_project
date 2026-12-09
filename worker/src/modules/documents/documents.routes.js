import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toId } from '../../lib/validate.js';
import { notFound } from './documents.rules.js';
import { listDocs, listOrgs, getDoc, createDoc, updateDoc, setStatus, withdrawDoc, deleteDoc, addNote, deleteNote, dueList } from './documents.service.js';
import { parseDocText } from './documents.parse.js';

// /api/documents — 공문 대장 (실제 저장). 실제 처리는 documents.service.js · 첨부 읽기는 documents.parse.js
//   GET    /?dir=&status=&q=&mine=&org=&statuses=&from=&to=&offset=&limit= → { docs, total, counts, myOpen, mineCount, openCount }
//          mine: assigned | created, status: 상태 · open · done, org: 상대 기관, statuses: 상태 여러 개(쉼표), from · to: 공문 일자
//   GET    /orgs?dir=          → { orgs: [{ org, n }] }  상대 기관 목록 (머리줄 걸러내기, 많은 순)
//   GET    /due?from=&to=      → { docs }   캘린더: 그 기간에 회신 기한인 내 공문 (62일까지)
//   POST   /parse              → { fields, ai, note? }  { text } 첨부에서 뽑은 글 → 등록 칸 (저장 안 함)
//   GET    /:id                → { doc }    (+ files, notes, replies, original)
//   POST   /                   → 201 { doc }  { dir: 'in'|'out', title, org, orgRef, docDate, body, department, assigneeId, dueDate, replyTo, cc, signer, fileIds }
//   PATCH  /:id                → { doc }    (전체를 다시, dir 은 못 바꿈)
//   PUT    /:id/status         → { doc }    { status, reason } — 발송 취소(발송완료 → 작성중)는 reason 필수, 철회한 공문을 단계로 되돌리면 철회 취소
//   POST   /:id/withdraw       → { doc }    { reason } — 철회 (수신: 보낸 곳이 철회 / 발신: 발송한 공문을 거둬들임)
//   DELETE /:id                → { ok }
//   POST   /:id/notes          → { doc }    { body } 검토 의견
//   DELETE /notes/:noteId      → { doc }
const router = new Hono();
router.use(requireAuth);

const idOf = (c, name = 'id') => {
  const id = toId(c.req.param(name));
  if (!id) throw notFound();
  return id;
};
const body = (c) => c.req.json().catch(() => ({}));
const me = (c) => c.get('user');

router.get('/', async (c) => {
  const q = (k) => c.req.query(k);
  const statuses = (q('statuses') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return c.json(await listDocs(me(c), { dir: q('dir'), status: q('status'), q: q('q'), mine: q('mine'), org: q('org'), statuses, from: q('from'), to: q('to'), offset: q('offset'), limit: q('limit') }));
});
router.get('/orgs', async (c) => c.json({ orgs: await listOrgs(me(c), { dir: c.req.query('dir') }) }));
router.get('/due', async (c) => c.json({ docs: await dueList(me(c), c.req.query('from'), c.req.query('to')) }));
router.post('/parse', async (c) => c.json(await parseDocText(me(c), (await body(c)).text)));
router.delete('/notes/:noteId', async (c) => c.json({ doc: await deleteNote(me(c), idOf(c, 'noteId')) }));
router.get('/:id', async (c) => c.json({ doc: await getDoc(me(c), idOf(c)) }));
router.post('/', async (c) => {
  const input = await body(c);
  return c.json({ doc: await createDoc(me(c), input.dir, input) }, 201);
});
router.patch('/:id', async (c) => c.json({ doc: await updateDoc(me(c), idOf(c), await body(c)) }));
router.put('/:id/status', async (c) => {
  const b = await body(c);
  return c.json({ doc: await setStatus(me(c), idOf(c), b.status, b.reason) });
});
router.post('/:id/withdraw', async (c) => c.json({ doc: await withdrawDoc(me(c), idOf(c), (await body(c)).reason) }));
router.delete('/:id', async (c) => {
  await deleteDoc(me(c), idOf(c));
  return c.json({ ok: true });
});
router.post('/:id/notes', async (c) => c.json({ doc: await addNote(me(c), idOf(c), (await body(c)).body) }));

export default router;
