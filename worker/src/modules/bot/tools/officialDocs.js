import { registerTool } from './registry.js';
import { listDocs, getDoc } from '../../documents/documents.service.js';

// 공문 도구 (보기만). 등록 · 상태 바꾸기는 사람이 공문 화면에서
const brief = (d) => ({
  id: d.id,
  docNo: d.docNo,
  kind: d.dir === 'in' ? '수신' : '발신',
  title: d.title,
  org: d.org,
  date: d.docDate,
  status: d.status,
  assignee: d.assignee?.nickname ?? (d.department ? `${d.department} (담당자 미정)` : null),
  dueDate: d.dueDate,
  overdue: d.dueIn !== null && d.dueIn < 0,
});

registerTool({
  name: 'list_official_docs',
  description: '공문 대장 찾기 (외부 기관·협력사와 주고받은 수신·발신 공문). "내 담당 공문", "처리 안 된 공문", "새솔시 공문 찾아줘", "회신 기한 지난 공문" 같은 질문에.',
  params: {
    q: { type: 'string', description: '찾을 말 (제목·기관·문서번호·본문)' },
    dir: { type: 'string', enum: ['in', 'out'], description: 'in 수신 / out 발신 (비우면 모두)' },
    open: { type: 'boolean', description: '처리 안 끝난 것만이면 true' },
    mine: { type: 'boolean', description: '내 담당(나 또는 내 부서)만이면 true' },
  },
  async run({ user }, { q, dir, open, mine }) {
    const { docs, total, myOpen } = await listDocs(user, { q, dir, status: open ? 'open' : undefined, mine: mine ? 'assigned' : undefined, limit: 30 });
    return { data: { total, myOpenCount: myOpen, docs: docs.map(brief) } };
  },
});

registerTool({
  name: 'read_official_doc',
  description: '공문 하나 자세히 (본문 · 담당 · 회신 기한 · 회신 공문 · 검토 의견). docId 는 list_official_docs 에서.',
  params: { docId: { type: 'integer', description: '공문 id' } },
  required: ['docId'],
  async run({ user }, { docId }) {
    const d = await getDoc(user, docId);
    return {
      data: {
        ...brief(d),
        orgRef: d.orgRef || null,
        body: d.body,
        replies: d.replies.map(brief),
        original: d.original ? brief(d.original) : null,
        notes: d.notes.filter((n) => n.kind === 'comment').map((n) => `${n.user?.nickname ?? '?'}: ${n.body}`),
      },
    };
  },
});
