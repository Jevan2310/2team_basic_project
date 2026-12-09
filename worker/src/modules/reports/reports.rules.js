import { isDate } from '../calendar/calendar.rules.js';
import { nowKst, addDays, daysBetween } from '../meetings/meetings.rules.js';

// 주간보고 입력 규칙 (서버가 최종 확인. 화면 client/src/reports/reportStore.js 의 REPORT_LIMITS 와 같게)
export const DONE_MAX = 1500;
export const NEXT_MAX = 1500;
export const ISSUE_MAX = 600;
export const FEEDBACK_MAX = 300;
export const PAST_WEEKS = 12; // 12주 전 보고까지 쓰고 고칠 수 있음
export const DEADLINE_TIME = '18:00'; // 금요일 18:00
export const REMIND_GAP_MIN = 10;

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
export const forbidden = (message) => Object.assign(new Error(message), { status: 403 });
export const notFound = () => Object.assign(new Error('없거나 볼 수 없는 주간보고예요.'), { status: 404 });

// 그 날이 든 주의 월요일
export function mondayOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 일 … 6 토
  return addDays(key, dow === 0 ? -6 : 1 - dow);
}
export const thisWeek = () => mondayOf(nowKst().date);

// 주소로 받은 주 → 월요일 키 (비었으면 이번 주, 월요일이 아니면 그 주 월요일로)
export function weekOf(value) {
  if (value === undefined || value === null || value === '') return thisWeek();
  if (!isDate(value)) throw badRequest('주는 YYYY-MM-DD 로 보내 주세요.');
  return mondayOf(value);
}

// 마감: 그 주 금요일 18:00 → 'YYYY-MM-DD HH:MM' (submitted_at 'YYYY-MM-DD HH:MM:SS' 와 바로 비교)
export const deadlineOf = (week) => `${addDays(week, 4)} ${DEADLINE_TIME}`;
export const isLate = (week, submittedAt) => Boolean(submittedAt) && submittedAt.slice(0, 16) > deadlineOf(week);
// 그 주(일요일)가 다 지나서 낸 보고 = 사후 작성
export const isPosthoc = (week, submittedAt) => Boolean(submittedAt) && submittedAt.slice(0, 10) > addDays(week, 6);
// 지난 주 중 빠진 보고를 찾아 보여 줄 기간 (사후 작성 바로가기)
export const MISSED_WEEKS = 4;
export function deadlinePassed(week) {
  const now = nowKst();
  return `${now.date} ${now.time}` > deadlineOf(week);
}

// 쓸 수 있는 주: 이번 주부터 12주 전까지 (앞으로 올 주는 안 됨)
export function checkWritableWeek(week) {
  const current = thisWeek();
  if (week > current) throw badRequest('다음 주 보고는 아직 쓸 수 없어요.');
  if (daysBetween(week, current) > PAST_WEEKS * 7) throw badRequest(`${PAST_WEEKS}주보다 오래된 보고는 고칠 수 없어요.`);
}

const text = (v, max, label) => {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (s.length > max) throw badRequest(`${label}은(는) ${max}자까지예요.`);
  return s;
};

// input = { done, next, issue } → 정리한 값. submit 이면 한 일·다음 주 할 일이 있어야
export function cleanReport(input, { submit = false } = {}) {
  const v = input && typeof input === 'object' ? input : {};
  const out = { done: text(v.done, DONE_MAX, '이번 주 한 일'), next: text(v.next, NEXT_MAX, '다음 주 할 일'), issue: text(v.issue, ISSUE_MAX, '이슈') };
  if (submit && (!out.done || !out.next)) throw badRequest('제출하려면 이번 주 한 일과 다음 주 할 일을 적어 주세요.');
  if (!out.done && !out.next && !out.issue) throw badRequest('적은 내용이 없어요.');
  return out;
}

export const cleanFeedback = (v) => text(v, FEEDBACK_MAX, '의견');
