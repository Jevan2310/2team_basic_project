import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import {
  listDocs, countDocs, getDoc, listRules, createDoc, updateDoc, removeDoc, submitDoc, withdrawDoc,
  approveDoc, delegateDoc, rejectDoc, getSignature, setSignature,
} from './approval.service.js';

// /api/approvals — 전자결재. 실제 처리와 권한 확인은 approval.service.js
//   GET    /?box=todo|mine|draft|progress|done|rejected&q=&form=&from=&to=&offset=&limit= → { docs, total }  결재함 (서명 이미지는 빼고)
//          q: 제목 · 기안자 · 문서번호, form: 양식, from · to: 상신(없으면 작성)일, limit ≤ 200. 관리자는 진행 · 완료 · 반려 함에서 모든 문서
//   GET    /counts                                       → { counts }  결재함별 개수
//   GET    /rules                                        → { rules }   전결 규칙
//   GET    /me/signature · PUT { image } · DELETE        → { image }   내 서명
//   GET    /:docNo                                       → { doc }     문서 하나 (기안자 · 결재선만)
//   POST   /  { form, title, values, line: [사람 id], submit?, roomId? } → 201 { doc }
//   PATCH  /:docNo  { title, values, line, roomId? }     → { doc }  임시 · 반려 · 회수일 때 기안자만
//   DELETE /:docNo                                       임시 문서만
//   POST   /:docNo/submit { roomId? }                    상신 / 재상신 (기안자)
//   POST   /:docNo/withdraw { comment? }                 회수 (기안자: 진행 중 언제든, 결재가 시작됐으면 사유 필수 / 관리자: 강제 회수, 사유 필수)
//   POST   /:docNo/approve  { comment?, useSignature? }  승인 (지금 차례인 사람)
//   POST   /:docNo/delegate { comment, useSignature? }   전결 (지금 차례 + 팀장)
//   POST   /:docNo/reject   { comment }                  반려 (지금 차례)
// 바뀌면 관련된 사람들에게 소켓 approval:changed
const router = new Hono();
router.use(requireAuth);

const body = (c) => c.req.json().catch(() => ({}));
const me = (c) => c.get('user');
const docNo = (c) => String(c.req.param('docNo') ?? '').slice(0, 30);

router.get('/', async (c) => {
  const q = (k) => c.req.query(k);
  return c.json(await listDocs(me(c), q('box'), { q: q('q'), form: q('form'), from: q('from'), to: q('to'), offset: q('offset'), limit: q('limit') }));
});
router.get('/counts', async (c) => c.json({ counts: await countDocs(me(c)) }));
router.get('/rules', async (c) => c.json({ rules: await listRules() }));

router.get('/me/signature', async (c) => c.json({ image: await getSignature(me(c)) }));
router.put('/me/signature', async (c) => c.json({ image: await setSignature(me(c), (await body(c)).image ?? '') }));
router.delete('/me/signature', async (c) => c.json({ image: await setSignature(me(c), null) }));

router.get('/:docNo', async (c) => c.json({ doc: await getDoc(me(c), docNo(c)) }));
router.post('/', async (c) => c.json({ doc: await createDoc(me(c), await body(c)) }, 201));
router.patch('/:docNo', async (c) => c.json({ doc: await updateDoc(me(c), docNo(c), await body(c)) }));
router.delete('/:docNo', async (c) => {
  await removeDoc(me(c), docNo(c));
  return c.json({ ok: true });
});
router.post('/:docNo/submit', async (c) => c.json({ doc: await submitDoc(me(c), docNo(c), await body(c)) }));
router.post('/:docNo/withdraw', async (c) => c.json({ doc: await withdrawDoc(me(c), docNo(c), await body(c)) }));
router.post('/:docNo/approve', async (c) => c.json({ doc: await approveDoc(me(c), docNo(c), await body(c)) }));
router.post('/:docNo/delegate', async (c) => c.json({ doc: await delegateDoc(me(c), docNo(c), await body(c)) }));
router.post('/:docNo/reject', async (c) => c.json({ doc: await rejectDoc(me(c), docNo(c), await body(c)) }));

export default router;
