import { toId } from '../../lib/validate.js';
import { isDate } from '../calendar/calendar.rules.js';

// 공지 입력값 검사 (서버가 최종 확인. 화면도 같은 한도를 씀)
export const TITLE_MAX = 80;
export const BODY_MAX = 2000;
export const FILES_MAX = 5;
export const REMIND_GAP_MIN = 10; // 다시 알리기는 같은 공지에 10분에 한 번
export const SCOPES = ['all', 'department'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
export const forbidden = (message) => Object.assign(new Error(message), { status: 403 });
export const notFound = () => Object.assign(new Error('없는 공지예요.'), { status: 404 });

// input = { scope, department?, title, body, must, pinned, fileIds, eventDate?, eventStart?, eventEnd? }
//   일시(선택): eventDate 'YYYY-MM-DD' 가 있으면 캘린더에. eventStart 없으면 종일, eventEnd 는 시작보다 뒤 → 정리한 값 (권한 확인은 service 에서)
export function cleanNotice(input) {
  const v = input && typeof input === 'object' ? input : {};
  const scope = SCOPES.includes(v.scope) ? v.scope : null;
  if (!scope) throw badRequest('대상(전체·부서)을 골라 주세요.');
  const title = String(v.title ?? '').trim();
  if (!title) throw badRequest('공지 제목을 적어 주세요.');
  if (title.length > TITLE_MAX) throw badRequest(`제목은 ${TITLE_MAX}자까지예요.`);
  const body = String(v.body ?? '').replace(/\r\n/g, '\n').trim();
  if (body.length > BODY_MAX) throw badRequest(`내용은 ${BODY_MAX}자까지예요.`);
  const department = scope === 'department' ? String(v.department ?? '').trim() || null : null;
  const raw = Array.isArray(v.fileIds) ? v.fileIds : [];
  const fileIds = [...new Set(raw.map(toId).filter(Boolean))];
  if (fileIds.length > FILES_MAX) throw badRequest(`첨부는 ${FILES_MAX}개까지예요.`);
  const ev = cleanWhen(v);
  return { scope, department, title, body, must: Boolean(v.must), pinned: Boolean(v.pinned), fileIds, ...ev };
}

function cleanWhen(v) {
  const none = { eventDate: null, eventStart: null, eventEnd: null };
  if (v.eventDate === undefined || v.eventDate === null || v.eventDate === '') return none;
  if (!isDate(v.eventDate)) throw badRequest('일시의 날짜를 확인해 주세요.');
  const start = v.eventStart ? String(v.eventStart) : null;
  const end = v.eventEnd ? String(v.eventEnd) : null;
  if (!start) {
    if (end) throw badRequest('끝 시각만 있을 수는 없어요. 시작 시각을 넣어 주세요.');
    return { ...none, eventDate: v.eventDate };
  }
  if (!TIME_RE.test(start) || (end && !TIME_RE.test(end))) throw badRequest('시각은 HH:MM 으로 넣어 주세요.');
  if (end && end <= start) throw badRequest('끝 시각은 시작 시각보다 뒤여야 해요.');
  return { eventDate: v.eventDate, eventStart: start, eventEnd: end };
}
