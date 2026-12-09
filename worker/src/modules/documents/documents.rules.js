import { toId } from '../../lib/validate.js';
import { isDate } from '../calendar/calendar.rules.js';

// 공문 입력 규칙 (서버가 최종 확인. 화면 client/src/documents/docStore.js 의 DOC_LIMITS 와 같게)
export const LIMITS = { title: 100, org: 60, orgRef: 40, body: 5000, cc: 100, signer: 60, files: 10, note: 1000, q: 50 };
export const DIRS = ['in', 'out'];
export const DIR_LABEL = { in: '수신', out: '발신' };
export const STATUSES = { in: ['접수', '검토중', '처리완료'], out: ['작성중', '발송완료'] };
export const FIRST_STATUS = { in: '접수', out: '작성중' };
export const DONE_STATUS = { in: '처리완료', out: '발송완료' };
// 철회: 단계 밖의 끝 상태. 수신 = 보낸 곳이 철회를 알려 옴, 발신 = 보낸 공문을 우리가 거둬들임 (사유 필수, 대장에는 남음)
export const WITHDRAWN = '철회';
export const ALL_STATUSES = [...STATUSES.in, ...STATUSES.out, WITHDRAWN];
export const CLOSED_SQL = `('처리완료', '발송완료', '철회')`; // 처리가 끝난 상태 (기한 · 할 일 · "처리 중" 수에서 빠짐)

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
export const forbidden = (message) => Object.assign(new Error(message), { status: 403 });
export const notFound = (what = '공문') => Object.assign(new Error(`없는 ${what}이에요.`), { status: 404 });

const text = (v, max, label, { required = false, multiline = false } = {}) => {
  let s = String(v ?? '');
  s = multiline ? s.replace(/\r\n/g, '\n').trim() : s.replace(/\s+/g, ' ').trim();
  if (required && !s) throw badRequest(`${label}을(를) 적어 주세요.`);
  if (s.length > max) throw badRequest(`${label}은(는) ${max}자까지예요.`);
  return s;
};

// input = { dir, title, org, orgRef, docDate, body, department, assigneeId, dueDate, replyTo, cc, signer, fileIds }
// → 정리한 값 (부서 · 사람 · 파일 · 회신 대상이 있는지는 service 에서 DB 로)
export function cleanDoc(input, dir) {
  const v = input && typeof input === 'object' ? input : {};
  if (!DIRS.includes(dir)) throw badRequest('수신 · 발신 중에서 골라 주세요.');
  const out = {
    title: text(v.title, LIMITS.title, '제목', { required: true }),
    org: text(v.org, LIMITS.org, dir === 'in' ? '보낸 곳' : '받는 곳', { required: true }),
    orgRef: text(v.orgRef, LIMITS.orgRef, '상대 문서번호'),
    body: text(v.body, LIMITS.body, '본문', { multiline: true }),
    cc: dir === 'out' ? text(v.cc, LIMITS.cc, '참조') : '',
    signer: dir === 'out' ? text(v.signer, LIMITS.signer, '발신 명의') : '',
    department: v.department ? String(v.department).trim() : null,
    assigneeId: v.assigneeId ? toId(v.assigneeId) : null,
    dueDate: null,
    replyTo: dir === 'out' && v.replyTo ? toId(v.replyTo) : null,
  };
  if (!isDate(v.docDate)) throw badRequest(dir === 'in' ? '받은 날을 골라 주세요.' : '시행일을 골라 주세요.');
  out.docDate = v.docDate;
  if (dir === 'in' && v.dueDate) {
    if (!isDate(v.dueDate)) throw badRequest('회신 기한 날짜를 확인해 주세요.');
    if (v.dueDate < v.docDate) throw badRequest('회신 기한이 받은 날보다 앞이에요.');
    out.dueDate = v.dueDate;
  }
  if (v.assigneeId && !out.assigneeId) throw badRequest('담당자를 다시 골라 주세요.');
  const raw = Array.isArray(v.fileIds) ? v.fileIds : [];
  out.fileIds = [...new Set(raw.map(toId).filter(Boolean))];
  if (out.fileIds.length > LIMITS.files) throw badRequest(`첨부는 ${LIMITS.files}개까지예요.`);
  return out;
}

export function checkStatus(dir, status) {
  if (!STATUSES[dir]?.includes(status)) throw badRequest(`상태는 ${STATUSES[dir].join(' · ')} 중에서 골라 주세요.`);
  return status;
}

export const cleanNote = (v) => text(v, LIMITS.note, '의견', { required: true, multiline: true });
export const cleanReason = (v, label) => text(v, 300, `${label} 사유`, { required: true });
