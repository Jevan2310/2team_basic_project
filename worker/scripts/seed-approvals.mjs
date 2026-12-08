// 전자결재 시험 데이터: (worker 폴더) npm run dev 를 켜 둔 채로, npm run seed:users 다음에 npm run seed:approvals
// ⚠️ 개발용 (내 컴퓨터의 로컬 DB 에만). 배포 DB 에 넣으려면 일부러 BASE=https://<배포 주소> REMOTE=1 을 붙여야 한다
//  1) test4 (최테스트 · 개발팀 사원) 추가 — "내 팀장 자동 채움"을 보이려고 (test4 의 팀장 = test1)
//  2) 직책: test1 · admin = 팀장, test2 · test3 · test4 = 사원 (가입 화면에서 고르는 기능은 아직 없음)
//  3) 시연 문서 6건을 실제 결재 API 로 만든다 (서버 검사 · 차례 · 알림을 그대로 거침). 이미 있으면 건너뜀
import { execSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const where = process.env.REMOTE ? '--remote' : '--local';
const PASSWORD = 'test1234';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// 1) test4
const t4 = await call('/auth/signup', {
  method: 'POST',
  body: { username: 'test4', password: PASSWORD, nickname: '최테스트', department: '개발팀', workEmail: 'test4@teamtalk.test', officePhone: '1004' },
});
if (t4.status === 201) console.log('추가: test4');
else if (t4.status === 409) console.log('이미 있음: test4');
else throw new Error(`test4: ${t4.status} ${JSON.stringify(t4.data)}`);

// 2) 직책 (가입 API 로는 못 바꾸는 값이라 SQL 로)
const sql = `
UPDATE users SET position = '팀장' WHERE username IN ('test1', 'admin');
UPDATE users SET position = '사원' WHERE username IN ('test2', 'test3', 'test4');
`;
// SQL 은 임시 파일로 넘긴다 (윈도에서 npx 는 셸로 실행돼 --command 의 따옴표가 깨짐)
const file = join(tmpdir(), `seed-approvals-${process.pid}.sql`);
writeFileSync(file, sql);
try {
  execSync(`npx wrangler d1 execute teamtalk ${where} --file "${file}"`, { stdio: ['ignore', 'ignore', 'inherit'] });
} finally {
  rmSync(file, { force: true });
}
console.log('직책: test1 · admin = 팀장, test2 · test3 · test4 = 사원');

// 3) 시연 문서
const token = {};
const ids = {};
for (const u of ['test1', 'test2', 'test3', 'test4', 'admin']) {
  const r = await call('/auth/login', { method: 'POST', body: { username: u, password: PASSWORD } });
  if (r.status !== 200) throw new Error(`${u} 로그인 실패: ${r.status} ${JSON.stringify(r.data)} (npm run seed:users 를 먼저)`);
  token[u] = r.data.token;
  ids[u] = r.data.user.id;
}
const mine = await call('/approvals/counts', { token: token.test4 });
if (mine.data.counts && mine.data.counts.mine + mine.data.counts.draft > 0) {
  console.log('시연 문서: 이미 있음 (건너뜀)');
  process.exit(0);
}

const day = (n) => {
  const d = new Date(Date.now() + 9 * 3600 * 1000 + n * 86400000);
  return d.toISOString().slice(0, 10);
};
const md = (k) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
async function draft(who, form, title, values, line, submit = true) {
  const r = await call('/approvals', { method: 'POST', token: token[who], body: { form, title, values, line: line.map((u) => ids[u]), submit } });
  if (r.status !== 201) throw new Error(`${who} ${form}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.doc.id;
}
async function act(who, docNo, action, comment = '') {
  const r = await call(`/approvals/${docNo}/${action}`, { method: 'POST', token: token[who], body: { comment } });
  if (r.status !== 200) throw new Error(`${who} ${action} ${docNo}: ${r.status} ${JSON.stringify(r.data)}`);
}

// ① test4 휴가 → test1 차례 (test1 로 로그인하면 "내 결재 대기")
const v = { type: '연차', from: day(7), to: day(8), reason: '가족 행사', proxy: '김테스트' };
await draft('test4', 'vacation', `연차 신청 (${md(v.from)} ~ ${md(v.to)})`, v, ['test1', 'admin']);
// ② test4 구매 → test1 승인 → admin 차례
const p = await draft('test4', 'purchase', '27인치 모니터 구매 요청', { item: '27인치 모니터', qty: 2, unitPrice: 240000, reason: '신규 입사자 장비', vendor: '다온전자' }, ['test1', 'admin']);
await act('test1', p, 'approve', '필요한 장비라 승인합니다.');
// ③ test2 지출 → admin 최종 승인
const e = await draft('test2', 'expense', '고객사 미팅 식대 지출 결의', { purpose: '고객사 미팅 식대', amount: 86000, spentOn: day(-2), method: '법인카드', detail: '참석 4명' }, ['admin']);
await act('admin', e, 'approve', '확인했습니다.');
// ④ test3 근태 정정 → admin 반려
const a = await draft('test3', 'attendance', `${md(day(-1))} 근태 정정`, { date: day(-1), correction: '출근 09:00 → 08:40', reason: '지문 인식 오류' }, ['admin']);
await act('admin', a, 'reject', '출입 기록을 첨부해서 다시 올려 주세요.');
// ⑤ test4 업무 계획 임시저장
await draft('test4', 'plan', '메신저 2차 개발 계획 승인', { task: '메신저 2차 개발', start: day(0), end: day(60), owner: '최테스트', goal: '전자결재 · 알림 연동', cost: 3000000 }, ['test1'], false);
// ⑥ test1 대금 지급 → admin 차례
await draft('test1', 'payment', '한별시스템(주) 대금 지급', { payee: '한별시스템(주)', amount: 1650000, date: day(3), reason: '12월 유지보수 대금' }, ['admin']);

console.log('시연 문서 6건: test1 대기 1 · admin 대기 2 · 완료 1 · 반려 1 · 임시 1');
