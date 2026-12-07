import { registerTool } from './registry.js';
import { apiAs, ToolError } from '../internal.js';

// 사람·부서·내 프로필 도구 (기존 /api/users · /api/departments · /api/auth/me)
registerTool({
  name: 'find_people',
  description: '직원 찾기 (이름이나 부서로). 공개 정보(id·이름·부서)만. 다른 도구에 사람 id 가 필요할 때 써요.',
  params: { query: { type: 'string', description: '이름이나 부서 일부 (비우면 전체)' } },
  async run({ user }, { query }) {
    const { users } = await apiAs(user, 'GET', '/users');
    const q = (query ?? '').toLowerCase();
    const found = users.filter((u) => !q || u.nickname.toLowerCase().includes(q) || (u.department ?? '').toLowerCase().includes(q));
    return { data: found.slice(0, 30).map((u) => ({ id: u.id, nickname: u.nickname, department: u.department, me: u.id === user.id })) };
  },
});

registerTool({
  name: 'list_departments',
  description: '부서(팀) 목록.',
  async run({ user }) {
    const { departments } = await apiAs(user, 'GET', '/departments');
    return { data: departments.map((d) => d.name) };
  },
});

registerTool({
  name: 'my_profile',
  description: '내 프로필 (이름·부서·회사 메일·전화번호 등).',
  async run({ user }) {
    const { user: me } = await apiAs(user, 'GET', '/auth/me');
    const { username, ...rest } = me; // 로그인 아이디는 AI 에게 보내지 않음
    return { data: rest };
  },
});

const PROFILE = {
  nickname: { type: 'string', description: '이름 (1~20자)' },
  department: { type: 'string', description: '부서 이름 (list_departments 중 하나, "없음"이면 부서 없음)' },
  workEmail: { type: 'string', description: '회사 메일' },
  googleEmail: { type: 'string', description: '구글 메일 (빈 글자 "-" 면 지움)' },
  officePhone: { type: 'string', description: '사내 전화번호' },
  mobilePhone: { type: 'string', description: '핸드폰 (빈 글자 "-" 면 지움)' },
};
const LABEL = { nickname: '이름', department: '부서', workEmail: '회사 메일', googleEmail: '구글 메일', officePhone: '사내 전화', mobilePhone: '핸드폰' };
function profileBody(a) {
  const body = {};
  for (const k of Object.keys(PROFILE)) {
    if (a[k] === undefined) continue;
    if (k === 'department') body.department = a.department === '없음' ? null : a.department;
    else if ((k === 'googleEmail' || k === 'mobilePhone') && a[k] === '-') body[k] = '';
    else body[k] = a[k];
  }
  if (!Object.keys(body).length) throw new ToolError('바꿀 내용을 사용자에게 물어보세요.');
  return body;
}

registerTool({
  name: 'update_profile',
  description: '내 프로필 고치기 (보낸 칸만 바뀜).',
  params: PROFILE,
  write: true,
  confirm: async (_ctx, a) => ({ title: '내 프로필 고치기', lines: Object.entries(profileBody(a)).map(([k, v]) => `${LABEL[k]}: ${v === null ? '없음' : v === '' ? '(지움)' : v}`) }),
  async run({ user }, a) {
    await apiAs(user, 'PATCH', '/users/me', profileBody(a));
    return { text: '프로필을 고쳤어요.' };
  },
});
