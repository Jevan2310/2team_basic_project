import { registerTool } from './registry.js';
import { overview, getReport } from '../../reports/reports.service.js';

// 주간보고 도구 (보기만). 쓰기·제출은 사람이 주간보고 화면에서 (초안은 화면의 "봇 초안" 버튼)
const DATE = { type: 'string', description: '그 주의 아무 날 (YYYY-MM-DD, 비우면 이번 주)' };
const STATUS = { none: '안 냄', draft: '임시 저장', submitted: '제출' };

registerTool({
  name: 'weekly_report_status',
  description: '주간보고 현황: 내 보고 상태, 내 부서 사람들의 제출 현황(누가 냈고 누가 안 냈는지, 늦게 냄, 팀장 확인), 팀별 제출 순위. "주간보고 냈어?", "우리 팀 누가 안 냈어?", "어느 팀이 제일 많이 냈어?" 같은 질문에.',
  params: { week: DATE },
  async run({ user }, { week }) {
    const o = await overview(user, { week });
    return {
      data: {
        week: o.week,
        deadline: `${o.deadline} (금요일)`,
        deadlinePassed: o.closed,
        mine: o.mine ? { id: o.mine.id, status: STATUS[o.mine.status], late: o.mine.late, checked: Boolean(o.mine.checked), feedback: o.mine.feedback || null } : { status: '아직 안 씀' },
        team: o.team
          ? {
              department: o.team.department,
              submitted: `${o.team.submitted}/${o.team.total}명`,
              members: o.team.members.map((m) => ({ name: m.nickname, status: STATUS[m.status], late: m.late, checked: m.checked, reportId: m.reportId })),
            }
          : null,
        allTeams: o.teams.map((t) => ({ rank: t.rank, department: t.department, submitted: `${t.submitted}/${t.total}명` })),
        howToWrite: '써 달라고 하면 read_guide("주간보고") → 초안(api_call POST /api/reports/draft) → 사람에게 보여 준 뒤 제출은 원할 때만',
      },
    };
  },
});

registerTool({
  name: 'read_weekly_report',
  description: '주간보고 하나 읽기 (내 보고, 또는 같은 부서 사람의 제출된 보고). reportId 는 weekly_report_status 에서.',
  params: { reportId: { type: 'integer', description: '주간보고 id' } },
  required: ['reportId'],
  async run({ user }, { reportId }) {
    const r = await getReport(user, reportId);
    return { data: { week: r.week, author: r.author.nickname, status: STATUS[r.status], done: r.done, next: r.next, issue: r.issue || null, late: r.late, checked: r.checked, feedback: r.feedback || null } };
  },
});
