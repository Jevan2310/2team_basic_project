import { pool } from '../../lib/db.js';
import { googleFilesUnder } from '../drive/drive.service.js';
import { isGoogleStored } from '../drive/googleKinds.js';
import { ToolError } from './internal.js';

// ── 봇이 API 를 직접 부를 때(api_get · api_call)의 허용 · 차단 목록 ──
// 허용 목록에 있는 주소만. 차단 목록은 허용보다 먼저 (허용에 넣어도 막힘). 권한은 여기와 상관없이 API 가 묻는 사람으로 다시 확인
// 구글 드라이브 연동 파일(구글 문서 · 시트 · 슬라이드)은 이름 바꾸기 · 옮기기 · 휴지통 · 복원 · 영구 삭제 모두 막음 (2026-12-14 결정)

const ID = '\\d+';
const DENY = [
  [/.*/, /^\/admin(\/|$)/, '관리자 페이지 기능(데이터 · 기록 · 비밀번호 초기화 · 권한)은 봇이 할 수 없어요.'],
  [/.*/, /^\/auth(\/|$)/, '로그인 · 계정은 봇이 다룰 수 없어요.'],
  [/.*/, /^\/users\/me\/(password|avatar)/, '비밀번호 · 프로필 사진은 직접 바꿔 주세요.'],
  [/.*/, /^\/google(\/|$)/, '구글 연동은 봇이 다룰 수 없어요.'],
  [/.*/, new RegExp(`^/drive/(files|folders)/${ID}/google`), '구글 문서 파일은 봇이 다룰 수 없어요.'],
  [/^PUT$/, new RegExp(`^/drive/folders/${ID}/permissions`), '폴더 권한은 봇이 바꿀 수 없어요.'],
  [/^DELETE$/, /^\/drive\/trash\/?$/, '휴지통 비우기는 직접 해 주세요.'],
  [/.*/, /^\/bot(\/|$)/, '봇 설정은 봇이 다룰 수 없어요.'],
  [/^(PUT|DELETE)$/, /^\/approvals\/me\/signature/, '서명은 직접 등록해 주세요.'],
  [/^(POST|PUT|PATCH|DELETE)$/, /^\/users(\/|$)/, '사람 정보는 봇이 바꿀 수 없어요.'],
];

// [방법, 주소] — 주소는 /api 뒤 부분, ? 앞까지
const ALLOW = [
  [/^GET$/, /^\/(approvals|documents|reports|meetings|calendar|notices|drive|rooms|users|departments)(\/|$)/],
  // 전자결재: 기안 · 고치기 · 지우기(임시) · 상신 · 회수 · 승인 · 전결 · 반려
  [/^POST$/, /^\/approvals\/?$/],
  [/^(PATCH|DELETE)$/, /^\/approvals\/[A-Z]-\d{8}-\d{3}$/],
  [/^POST$/, /^\/approvals\/[A-Z]-\d{8}-\d{3}\/(submit|withdraw|approve|delegate|reject)$/],
  // 공문
  [/^POST$/, /^\/documents\/?$/],
  [/^(PATCH|DELETE)$/, new RegExp(`^/documents/${ID}$`)],
  [/^PUT$/, new RegExp(`^/documents/${ID}/status$`)],
  [/^POST$/, new RegExp(`^/documents/${ID}/(withdraw|notes)$`)],
  [/^DELETE$/, new RegExp(`^/documents/notes/${ID}$`)],
  // 주간보고
  [/^PUT$/, /^\/reports\/week\/\d{4}-\d{2}-\d{2}$/],
  [/^POST$/, /^\/reports\/(remind|draft)$/],
  [/^POST$/, new RegExp(`^/reports/${ID}/(unsubmit|check)$`)],
  // 회의실
  [/^POST$/, /^\/meetings\/?$/],
  [/^(PATCH|DELETE)$/, new RegExp(`^/meetings/${ID}$`)],
  // 캘린더
  [/^POST$/, /^\/calendar\/events\/?$/],
  [/^(PATCH|DELETE)$/, new RegExp(`^/calendar/events/${ID}$`)],
  // 공지
  [/^POST$/, /^\/notices\/?$/],
  [/^(PATCH|DELETE)$/, new RegExp(`^/notices/${ID}$`)],
  [/^POST$/, new RegExp(`^/notices/${ID}/(read|remind)$`)],
  [/^PUT$/, new RegExp(`^/notices/${ID}/star$`)],
  // 드라이브 (폴더 만들기 · 이름 · 옮기기 · 휴지통 · 복원 · 영구 삭제). 파일 내용 쓰기는 save_md 도구로
  [/^POST$/, /^\/drive\/folders\/?$/],
  [/^(PATCH|DELETE)$/, new RegExp(`^/drive/(folders|files)/${ID}$`)],
  [/^POST$/, new RegExp(`^/drive/trash/(folders|files)/${ID}/restore$`)],
  [/^DELETE$/, new RegExp(`^/drive/trash/(folders|files)/${ID}$`)],
  // 채팅방 (메시지 보내기는 send_message 도구로)
  [/^POST$/, /^\/rooms\/?$/],
  [/^POST$/, /^\/rooms\/direct$/],
  [/^POST$/, new RegExp(`^/rooms/${ID}/(join|invite|leave)$`)],
];

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

// 주소 정리: "/api/notices?x=1" · "notices" → { path: '/notices', query: 'x=1' }
export function normalizePath(raw) {
  let p = String(raw ?? '').trim();
  if (/^https?:/i.test(p)) throw new ToolError('주소는 /api/… 모양으로만 보내 주세요.');
  p = p.replace(/^\/?api(?=\/)/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  const [path, query = ''] = p.split('?');
  if (path.includes('..') || /\/\//.test(path)) throw new ToolError('주소가 잘못됐어요.');
  return { path: path.replace(/\/+$/, '') || '/', query };
}

// 구글 연동 파일이면 막기 (드라이브 파일 · 폴더를 바꾸는 요청)
export async function assertNotGoogle(kind, id) {
  if (kind === 'file') {
    const [rows] = await pool.query('SELECT stored_name AS s FROM files WHERE id = ?', [id]);
    if (rows[0] && isGoogleStored(rows[0].s)) throw new ToolError('구글 문서 파일은 봇이 다룰 수 없어요. 드라이브에서 직접 해 주세요.', 403);
  } else if ((await googleFilesUnder(id)).length) {
    throw new ToolError('이 폴더 안에 구글 문서 파일이 있어서 봇이 옮기거나 지울 수 없어요. 드라이브에서 직접 해 주세요.', 403);
  }
}

// 확인: 허용 목록 · 차단 목록 · 구글 파일. 통과하면 { method, path, url }
export async function checkApi(method, rawPath) {
  const m = String(method ?? '').toUpperCase();
  if (!METHODS.includes(m)) throw new ToolError('방법은 GET · POST · PUT · PATCH · DELETE 중 하나예요.');
  const { path, query } = normalizePath(rawPath);
  for (const [mm, pp, why] of DENY) if (mm.test(m) && pp.test(path)) throw new ToolError(why, 403);
  if (!ALLOW.some(([mm, pp]) => mm.test(m) && pp.test(path))) throw new ToolError(`봇이 쓸 수 없는 주소예요: ${m} /api${path}`, 403);
  if (m !== 'GET') {
    const d = /^\/drive\/(?:trash\/)?(folders|files)\/(\d+)/.exec(path);
    if (d) await assertNotGoogle(d[1] === 'files' ? 'file' : 'folder', Number(d[2]));
  }
  return { method: m, path, url: query ? `${path}?${query}` : path };
}

// 꼭 필요한 값 (확인 카드를 띄우기 전에 검사 → 빠졌으면 AI 에게 돌려줘서 다시 채우게). AI(Gemma)가 date 를 자주 빠뜨림 (2026-12-14 시험)
const REQUIRED = [
  ['POST', /^\/meetings$/, ['roomId', 'date', 'start', 'end', 'title']],
  ['PATCH', /^\/meetings\/\d+$/, ['roomId', 'date', 'start', 'end', 'title']],
  ['POST', /^\/approvals$/, ['form', 'title', 'values', 'line']],
  ['POST', /^\/calendar\/events$/, ['title', 'date']],
  ['POST', /^\/documents$/, ['dir', 'title', 'org']],
  ['POST', /^\/notices$/, ['scope', 'title', 'body']],
  ['PUT', /^\/reports\/week\/[\d-]+$/, ['done', 'next']],
  ['POST', /^\/approvals\/[^/]+\/(reject|delegate)$/, ['comment']],
];
export function assertBody(method, path, body) {
  const rule = REQUIRED.find(([m, p]) => m === method && p.test(path));
  if (!rule) return;
  const missing = rule[2].filter((k) => body?.[k] === undefined || body[k] === null || body[k] === '');
  if (missing.length) throw new ToolError(`body 에 꼭 필요한 값이 빠졌어요: ${missing.join(', ')}. 날짜는 YYYY-MM-DD. 채워서 다시 부르세요.`);
}

// 기존 도구 중 드라이브 파일 · 폴더를 바꾸는 것도 같은 구글 규칙 (agent 가 확인 카드 전 · 실행 전에 부름)
const TOOL_TARGET = {
  update_file: (a) => ['file', a.fileId],
  update_folder: (a) => ['folder', a.folderId],
  trash_item: (a) => [a.kind === 'folder' ? 'folder' : 'file', a.id],
  restore_item: (a) => [a.kind === 'folder' ? 'folder' : 'file', a.id],
  purge_item: (a) => [a.kind === 'folder' ? 'folder' : 'file', a.id],
};
export async function guardTool(name, args) {
  const target = TOOL_TARGET[name]?.(args ?? {});
  if (target && Number.isSafeInteger(Number(target[1]))) await assertNotGoogle(target[0], Number(target[1]));
}
