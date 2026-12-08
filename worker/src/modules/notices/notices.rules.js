import { toId } from '../../lib/validate.js';

// 공지 입력값 검사 (서버가 최종 확인. 화면도 같은 한도를 씀)
export const TITLE_MAX = 80;
export const BODY_MAX = 2000;
export const FILES_MAX = 5;
export const REMIND_GAP_MIN = 10; // 다시 알리기는 같은 공지에 10분에 한 번
export const SCOPES = ['all', 'department'];

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
export const forbidden = (message) => Object.assign(new Error(message), { status: 403 });
export const notFound = () => Object.assign(new Error('없는 공지예요.'), { status: 404 });

// input = { scope, department?, title, body, must, pinned, fileIds } → 정리한 값 (권한 확인은 service 에서)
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
  return { scope, department, title, body, must: Boolean(v.must), pinned: Boolean(v.pinned), fileIds };
}
