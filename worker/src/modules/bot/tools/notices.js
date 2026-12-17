import { registerTool } from './registry.js';
import { apiAs } from '../internal.js';

// 공지 도구. 기존 /api/notices 를 요청한 사람으로 (전체 공지는 관리자만, 부서 공지는 그 부서 사람, 최종 관리자는 아무 부서 — 서버 규칙 그대로)
const scopeText = (n) => (n.scope === 'all' ? '전체' : `${n.department} 부서`);
const brief = (n) => ({
  id: n.id,
  title: n.title,
  scope: scopeText(n),
  must: n.must,
  pinned: n.pinned,
  when: n.eventDate ? `${n.eventDate}${n.eventStart ? ` ${n.eventStart}${n.eventEnd ? `~${n.eventEnd}` : ''}` : ' 종일'}` : null,
  read: n.read,
  starred: n.starred,
  forMe: n.forMe,
  author: n.author?.nickname ?? null,
  createdAt: n.createdAt,
  readCount: n.readCount,
  total: n.total,
  attachments: n.fileIds.length,
});

registerTool({
  name: 'list_notices',
  description: '공지 목록 보기 (내가 볼 수 있는 전체·부서 공지, 고정 먼저 최신순). "안 읽은 공지", "필독 공지 있어?" 같은 질문에.',
  params: { unreadOnly: { type: 'boolean', description: '내가 아직 안 읽은 공지만이면 true' } },
  async run({ user }, { unreadOnly }) {
    const { notices } = await apiAs(user, 'GET', '/notices');
    const list = unreadOnly ? notices.filter((n) => n.forMe && !n.read) : notices;
    return { data: { count: list.length, notices: list.slice(0, 30).map(brief) } };
  },
});

registerTool({
  name: 'read_notice',
  description: '공지 하나 내용 보기 (본문·첨부 수·읽음 수). 내가 대상인 공지는 읽은 것으로 표시돼요. noticeId 는 list_notices 에서.',
  params: { noticeId: { type: 'integer', description: '공지 id' } },
  required: ['noticeId'],
  async run({ user }, { noticeId }) {
    const { notice } = await apiAs(user, 'GET', `/notices/${noticeId}`);
    if (notice.forMe && !notice.read) await apiAs(user, 'POST', `/notices/${noticeId}/read`);
    return {
      data: {
        ...brief(notice),
        body: notice.body,
        // 쓴 사람·관리자에게만 서버가 주는 값 (이름만)
        ...(notice.readers ? { unreadPeople: notice.readers.unread.map((u) => u.nickname) } : {}),
      },
    };
  },
});

const NOTICE_FIELDS = {
  scope: { type: 'string', enum: ['all', 'department'], description: 'all 전체 공지(관리자만) / department 부서 공지(내 부서, 최종 관리자만 아무 부서)' },
  department: { type: 'string', description: 'scope=department 일 때 부서 이름 (최종 관리자가 아니면 비우면 내 부서)' },
  title: { type: 'string', description: '제목 (80자까지)' },
  body: { type: 'string', description: '내용 (2000자까지)' },
  must: { type: 'boolean', description: '필독이면 true' },
  pinned: { type: 'boolean', description: '맨 위에 고정이면 true' },
  fileIds: { type: 'array', items: { type: 'integer' }, description: '첨부할 드라이브 파일 id (search_files 로 찾은 것, 5개까지)' },
  eventDate: { type: 'string', description: '일시 날짜 YYYY-MM-DD (교육·행사처럼 날짜가 있는 공지면. 넣으면 대상자 캘린더에 보임)' },
  eventStart: { type: 'string', description: '시작 시각 HH:MM (없으면 종일)' },
  eventEnd: { type: 'string', description: '끝 시각 HH:MM (선택)' },
};

registerTool({
  name: 'create_notice',
  description: '공지 올리기. 전체 공지는 관리자만, 부서 공지는 내 부서에 (최종 관리자만 다른 부서도).',
  params: NOTICE_FIELDS,
  required: ['scope', 'title'],
  write: true,
  async confirm(_ctx, a) {
    return {
      title: '공지 올리기',
      lines: [
        `대상: ${a.scope === 'all' ? '전체 직원' : `${a.department || '내'} 부서`}`,
        `제목: ${a.title}`,
        ...(a.must ? ['필독'] : []),
        ...(a.pinned ? ['맨 위 고정'] : []),
        ...(a.body ? [`내용: ${a.body.length > 120 ? `${a.body.slice(0, 120)}…` : a.body}`] : []),
        ...(a.fileIds?.length ? [`첨부 ${a.fileIds.length}개`] : []),
        ...(a.eventDate ? [`일시: ${a.eventDate}${a.eventStart ? ` ${a.eventStart}${a.eventEnd ? `~${a.eventEnd}` : ''}` : ' 종일'} (캘린더에 보임)`] : []),
      ],
    };
  },
  async run({ user }, a) {
    const { notice } = await apiAs(user, 'POST', '/notices', {
      scope: a.scope,
      department: a.department,
      title: a.title,
      body: a.body ?? '',
      must: Boolean(a.must),
      pinned: Boolean(a.pinned),
      fileIds: a.fileIds ?? [],
      eventDate: a.eventDate || null,
      eventStart: a.eventStart || null,
      eventEnd: a.eventEnd || null,
    });
    return { text: `📢 공지를 올렸어요: ${notice.title} (${scopeText(notice)}) — 공지 메뉴에서 볼 수 있어요.` };
  },
});

registerTool({
  name: 'remind_notice',
  description: '내가 쓴 공지(관리자는 모든 공지)를 아직 안 읽은 사람에게 다시 알리기 (같은 공지는 10분에 한 번).',
  params: { noticeId: { type: 'integer', description: '공지 id (list_notices)' } },
  required: ['noticeId'],
  write: true,
  async confirm({ user }, { noticeId }) {
    const { notice } = await apiAs(user, 'GET', `/notices/${noticeId}`);
    const n = notice.readers?.unread.length ?? notice.total - notice.readCount;
    return { title: '안 읽은 사람에게 다시 알리기', lines: [`공지: ${notice.title}`, `안 읽은 사람: ${n}명`] };
  },
  async run({ user }, { noticeId }) {
    const { sent } = await apiAs(user, 'POST', `/notices/${noticeId}/remind`);
    return { text: sent ? `🔔 ${sent}명에게 다시 알렸어요.` : '모두 읽어서 알릴 사람이 없어요.' };
  },
});
