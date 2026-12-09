import { toId } from '../../lib/validate.js';
import { kstString } from '../../lib/db.js';
import { isDate } from '../calendar/calendar.rules.js';

// 회의실 예약 입력 규칙 (서버가 최종 확인. 화면 client/src/meetings/meetingStore.js 의 MEETING_LIMITS 와 같게)
export const OPEN = '08:00'; // 예약할 수 있는 시간: 08:00 ~ 20:00, 30분 단위
export const CLOSE = '20:00';
export const STEP_MIN = 30;
export const TITLE_MAX = 40;
export const MEMO_MAX = 300;
export const ATTENDEES_MAX = 30;
export const AHEAD_DAYS = 180; // 오늘부터 180일 뒤까지 (반복 예약의 마지막 주도)
export const REPEAT_MAX = 12; // 매주 반복: 12주까지
export const ROOM_NAME_MAX = 30;
export const ROOM_TEXT_MAX = 40;
export const CAPACITY_MAX = 200;

const TIME_RE = /^([01]\d|2[0-3]):(00|30)$/;

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
export const forbidden = (message) => Object.assign(new Error(message), { status: 403 });
export const notFound = (what = '예약') => Object.assign(new Error(`없는 ${what}이에요.`), { status: 404 });
export const conflict = (message, extra = {}) => Object.assign(new Error(message), { status: 409, ...extra });

// 한국 시간 지금: { date: 'YYYY-MM-DD', time: 'HH:MM' }
export function nowKst() {
  const s = kstString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

const toUtc = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const addDays = (key, n) => new Date(toUtc(key) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);

// 'HH:MM' → 분
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

// input = { roomId, date, start, end, title, memo?, attendees?: [userId], repeatWeeks?: 1~12 }
// → 정리한 값 (회의실이 있는지·열렸는지·겹치는지·참석자가 있는 사람인지는 service 에서 DB 로)
export function cleanBooking(input, { allowPast = false } = {}) {
  const v = input && typeof input === 'object' ? input : {};
  const roomId = toId(v.roomId);
  if (!roomId) throw badRequest('회의실을 골라 주세요.');
  const title = String(v.title ?? '').trim();
  if (!title) throw badRequest('회의 이름을 적어 주세요.');
  if (title.length > TITLE_MAX) throw badRequest(`회의 이름은 ${TITLE_MAX}자까지예요.`);
  const memo = String(v.memo ?? '').replace(/\r\n/g, '\n').trim();
  if (memo.length > MEMO_MAX) throw badRequest(`메모는 ${MEMO_MAX}자까지예요.`);
  if (!isDate(v.date)) throw badRequest('날짜를 골라 주세요.');
  const start = String(v.start ?? '');
  const end = String(v.end ?? '');
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) throw badRequest('시각은 30분 단위(HH:00, HH:30)로 골라 주세요.');
  if (start < OPEN || end > CLOSE) throw badRequest(`회의실은 ${OPEN}~${CLOSE} 사이에 예약할 수 있어요.`);
  if (end <= start) throw badRequest('끝나는 시각이 시작보다 늦어야 해요.');

  const repeatWeeks = v.repeatWeeks === undefined || v.repeatWeeks === null ? 1 : Number(v.repeatWeeks);
  if (!Number.isInteger(repeatWeeks) || repeatWeeks < 1 || repeatWeeks > REPEAT_MAX) throw badRequest(`매주 반복은 ${REPEAT_MAX}주까지예요.`);

  const now = nowKst();
  if (!allowPast && (v.date < now.date || (v.date === now.date && end <= now.time))) throw badRequest('이미 지난 시간은 예약할 수 없어요.');
  const last = addDays(v.date, (repeatWeeks - 1) * 7);
  if (daysBetween(now.date, last) > AHEAD_DAYS) throw badRequest(`예약은 오늘부터 ${AHEAD_DAYS}일 뒤까지만 할 수 있어요.`);

  const raw = Array.isArray(v.attendees) ? v.attendees : [];
  const attendees = [...new Set(raw.map(toId).filter(Boolean))];
  if (attendees.length > ATTENDEES_MAX) throw badRequest(`참석자는 ${ATTENDEES_MAX}명까지 초대할 수 있어요.`);

  return { roomId, date: v.date, start, end, title, memo, attendees, repeatWeeks };
}

// 반복 예약의 날짜들 (첫 날부터 7일씩)
export const weeklyDates = (date, weeks) => Array.from({ length: weeks }, (_, i) => addDays(date, i * 7));

// 회의실 입력 (관리자) = { name, location, capacity, equipment, open }
export function cleanRoom(input) {
  const v = input && typeof input === 'object' ? input : {};
  const name = String(v.name ?? '').trim();
  if (!name) throw badRequest('회의실 이름을 적어 주세요.');
  if (name.length > ROOM_NAME_MAX) throw badRequest(`회의실 이름은 ${ROOM_NAME_MAX}자까지예요.`);
  const location = String(v.location ?? '').trim();
  const equipment = String(v.equipment ?? '').trim();
  if (location.length > ROOM_TEXT_MAX || equipment.length > ROOM_TEXT_MAX) throw badRequest(`위치·장비는 ${ROOM_TEXT_MAX}자까지예요.`);
  const capacity = Number(v.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > CAPACITY_MAX) throw badRequest(`인원은 1~${CAPACITY_MAX}명으로 적어 주세요.`);
  return { name, location, capacity, equipment, open: v.open === undefined ? true : Boolean(v.open) };
}
