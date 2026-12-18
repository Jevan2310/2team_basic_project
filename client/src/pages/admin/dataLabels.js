import { FORMS } from '../../workspace/approval.js';

// 데이터 탭 '데이터 상세' — DB 칸 · 값을 사람이 읽기 쉬운 말로 (2026-12-16)
//   칸 이름: 표마다 따로(TABLE_COLUMNS) → 없으면 공통(COLUMNS) → 없으면 DB 이름 그대로
//   값: 정해 둔 값은 한국어 + 색(VALUES), 날짜 · 크기 · 예/아니오 · JSON 은 모양으로 알아봄
//   DB 는 그대로 (읽기 전용 화면에서 보여 주는 말만 바꿈). 새 칸이 생기면 여기에 한 줄 더하면 됨

const COLUMNS = {
  id: '번호', created_at: '만든 때', updated_at: '바꾼 때', deleted_at: '지운 때', deleted_by: '지운 사람', edited_at: '고친 때',
  user_id: '사람', user_name: '이름', username: '아이디', nickname: '이름', name: '이름', title: '제목',
  department: '부서', position: '직책 구분', role: '권한', status: '상태', state: '상태', kind: '종류', type: '종류',
  action: '한 일', target: '대상', detail: '자세히', comment: '의견', reason: '이유', body: '내용', memo: '메모',
  room_id: '방', folder_id: '폴더', file_id: '파일', doc_id: '문서', notice_id: '공지', event_id: '일정', booking_id: '예약',
  message_id: '메시지', parent_id: '상위 폴더', owner_id: '주인', created_by: '만든 사람', uploaded_by: '올린 사람',
  granted_by: '준 사람', handled_by: '처리한 사람', handled_at: '처리한 때', resolved_by: '처리한 사람', resolved_at: '처리한 때',
  sort_order: '순서', step: '차례', level: '단계', date: '날짜', day: '날짜', week: '주', ip: 'IP', code: '코드',
  start_date: '시작일', end_date: '종료일', start_time: '시작 시각', end_time: '종료 시각', all_day: '하루 종일',
  connected_at: '연결한 때', read_at: '읽은 때', starred_at: '표시한 때', joined_at: '들어온 때', indexed_at: '색인한 때',
  reminded_at: '알린 때', submitted_at: '올린 때', completed_at: '끝난 때', checked_at: '확인한 때', checked_by: '확인한 사람',
  sent_at: '발송한 때', done_at: '처리 끝난 때', agreed_at: '동의한 때', due_date: '기한', doc_no: '문서 번호',
  size_bytes: '크기', mime_type: '파일 형식', original_name: '파일 이름', stored_name: '저장 이름', content: '내용',
  metadata: '추가 정보', color: '색', visibility: '공개 범위', location: '위치', capacity: '정원', equipment: '장비', open: '예약 받음',
  image: '서명 이미지', emoji: '이모지', version: '버전', agreed: '동의', doc: '문서', scope: '범위', pinned: '맨 위 고정',
  must: '필독', path: '주소', method: '방식', message: '오류 문구', page: '화면', job: '작업', writes: '쓰기 횟수',
  chunk_count: '조각 수', chunk_index: '조각 번호', inherit_permissions: '권한 물려받기', bot_enabled: '봇 읽기',
  subject_type: '대상 종류', subject_key: '대상 키', series_id: '반복 묶음', event_date: '행사 날짜', event_start: '행사 시작', event_end: '행사 끝',
  work_email: '회사 메일', google_email: '구글 메일', office_phone: '사내 전화', mobile_phone: '휴대폰', avatar_url: '사진',
  password_hash: '비밀번호', must_change_password: '비밀번호 바꿔야 함', password_changed_at: '비밀번호 바꾼 때', session_id: '로그인 세션',
  refresh_token: '구글 토큰', url: '주소', feed_url: '캘린더 주소', google_id: '구글 문서 번호', owner_email: '주인 메일',
  last_read_message_id: '마지막으로 읽은 메시지', direct_key: '1:1 키', active: '사용 중', forms: '양식', max_amount: '금액 한도', label: '이름',
};

const TABLE_COLUMNS = {
  admin_audit: { actor_id: '한 사람', actor_name: '한 사람 이름', target: '대상' },
  approval_docs: { form: '양식', drafter_id: '기안자', drafter_name: '기안자 이름', drafter_dept: '기안 부서', drafter_title: '기안자 직책', form_values: '입력값', final: '최종 처리', current_step: '결재 차례', room_id: '카드 보낸 방' },
  approval_history: { step: '차례', signature: '서명', rule_id: '전결 규칙', user_id: '처리자', user_name: '처리자 이름', user_title: '처리자 직책' },
  approval_lines: { user_id: '결재자', user_name: '결재자 이름', user_dept: '결재자 부서', user_title: '결재자 직책' },
  official_docs: { dir: '수신 · 발신', year: '연도', seq: '일련번호', org: '기관', org_ref: '기관 문서 번호', doc_date: '문서 날짜', assignee_id: '담당자', reply_to: '회신할 공문', cc: '참조', signer: '서명자', due_reminded: '기한 알린 날' },
  weekly_reports: { done: '한 일', next: '할 일', issue: '이슈', feedback: '피드백', auto_submitted: '자동 제출' },
  users: { title: '직책', department: '부서' },
  rooms: { name: '방 이름', owner_id: '주인 (봇 방)' },
  files: { name: '파일 이름' },
  bot_index: { name: '파일 이름', status: '읽은 결과' },
  meeting_bookings: { room_id: '회의실', owner_id: '예약한 사람', title: '회의 제목' },
  calendar_events: { user_id: '만든 사람' },
  notices: { author_id: '쓴 사람' },
  file_activity: { user_id: '한 사람' },
  ops_chat_flags: { created_at: '때', user_id: '쓴 사람', room_id: '방', message_id: '메시지', reporter_id: '신고한 사람', excerpt: '신고한 글', handled_by: '확인한 사람', handled_at: '확인한 때', review_note: '확인 사유' },
  ops_errors: { created_at: '때', status: '응답 코드', user_id: '요청한 사람' },
  ops_reports: { created_at: '받은 때', user_id: '보낸 사람', user_name: '보낸 사람 이름', title: '제목', body: '내용', reply: '답변', reply_unread: '답변 안 읽음', handled_by: '처리한 사람', handled_at: '처리한 때' },
  ops_job_runs: { created_at: '때', detail: '결과' },
  ops_login_failures: { created_at: '때' },
  ops_realtime_events: { created_at: '때' },
  r2_usage: { day: '날짜 (UTC)' },
  report_reminders: { week: '주' },
  positions: { level: '구분' },
  user_consents: { doc: '약관', agreed: '동의' },
  banned_words: { word: '낱말', off: '구분', created_by: '바꾼 사람', created_at: '바꾼 때' },
  login_logs: { created_at: '로그인한 때', user_agent: '브라우저', ended_at: '끝난 때', end_reason: '끝난 이유' },
};

// 색: blue(진행 · 정보) · green(정상 · 완료) · amber(주의 · 대기) · red(장애 · 실패 · 반려) · gray(끝남 · 기타)
const T = (label, tone = 'gray') => ({ label, tone });
// 상태 이름표는 표마다 실제로 쓰는 값만 (데이터 탭 걸러 보기 탭이 이 순서 · 이 개수로 나옴, 2026-12-18)
const JOB_STATE = { ok: T('정상', 'green'), warn: T('주의', 'amber'), critical: T('장애', 'red') }; // 예약 실행 결과
const ISSUE_STATE = { new: T('확인 전', 'red'), doing: T('처리 중', 'amber'), done: T('처리 완료', 'gray') }; // 오류 신고
// 채팅 신고 · 금칙어 (0026): 확인 중 → 관리자가 '확인하기'로 정상 · 주의 · 경고 중 하나를 고름. 서버 고장이 아니라서 '장애' 대신 '경고'
const FLAG_STATE = { new: T('확인 중', 'blue'), ok: T('정상', 'green'), warn: T('주의', 'amber'), critical: T('경고', 'red') };
const VALUES = {
  'approval_docs.status': { 임시: T('임시'), 진행: T('진행', 'blue'), 승인: T('승인', 'green'), 반려: T('반려', 'red'), 회수: T('회수') },
  'approval_history.action': { 상신: T('상신', 'blue'), 재상신: T('재상신', 'blue'), 승인: T('승인', 'green'), '최종 승인': T('최종 승인', 'green'), 전결: T('전결', 'green'), 반려: T('반려', 'red'), 회수: T('회수') },
  'official_docs.status': { 접수: T('접수', 'blue'), 검토중: T('검토중', 'amber'), 작성중: T('작성중', 'amber'), 처리완료: T('처리완료', 'green'), 발송완료: T('발송완료', 'green'), 철회: T('철회') },
  'official_docs.dir': { in: T('수신', 'blue'), out: T('발신', 'green') },
  'official_doc_notes.kind': { comment: T('메모', 'blue'), event: T('자동 기록') },
  'weekly_reports.status': { draft: T('작성 중', 'amber'), submitted: T('제출', 'green') },
  'bot_index.status': { ok: T('읽음', 'green'), empty: T('글 없음'), unsupported: T('읽을 수 없는 형식', 'amber'), error: T('오류', 'red') },
  'ops_login_failures.reason': { wrong_password: T('비밀번호 틀림', 'red'), no_user: T('없는 아이디', 'amber'), blocked: T('잠김', 'red') },
  'login_logs.end_reason': { logout: T('로그아웃'), idle: T('오래 동작 없음'), closed: T('브라우저 닫음'), replaced: T('새로 로그인함', 'blue'), forced: T('강제 로그아웃', 'amber'), revoked: T('다른 기기에서 끝냄', 'blue') },
  'ops_realtime_events.kind': { close: T('끊김', 'amber'), error: T('오류', 'red') },
  'ops_chat_flags.kind': { profanity: T('금칙어', 'red'), report: T('신고', 'amber') },
  'ops_chat_flags.state': FLAG_STATE,
  'banned_words.off': { 0: T('더한 낱말', 'amber'), 1: T('기본 목록에서 뺌') },
  'ops_reports.state': ISSUE_STATE,
  'ops_reports.reply_unread': { 0: T('읽음'), 1: T('안 읽음', 'blue') },
  'ops_job_runs.state': JOB_STATE,
  'ops_job_runs.job': { google_sync: T('구글 문서 맞추기'), report_deadline: T('주간보고 마감 자동 제출'), document_due: T('공문 회신 기한 알림') },
  'rooms.type': { group: T('단체', 'blue'), department: T('부서', 'green'), direct: T('1:1'), bot: T('봇', 'amber') },
  'messages.type': { text: T('글'), system: T('안내'), file: T('파일 공유', 'blue'), folder: T('폴더 공유', 'blue'), card: T('카드', 'blue'), bot: T('봇 답변', 'amber') },
  'folder_permissions.level': { view: T('보기'), edit: T('편집', 'blue'), manage: T('관리', 'amber') },
  'folder_permissions.subject_type': { user: T('사람'), department: T('부서'), all: T('모두') },
  'google_files.kind': { document: T('문서'), spreadsheet: T('스프레드시트'), presentation: T('프레젠테이션') },
  'calendar_events.visibility': { private: T('나만'), people: T('지정한 사람'), teams: T('부서'), all: T('전체') },
  'notices.scope': { all: T('전체 공지', 'blue'), department: T('부서 공지') },
  'positions.level': { 사원: T('사원'), 팀장: T('팀장', 'green') },
  'user_consents.doc': { terms: T('이용약관'), privacy: T('개인정보 수집 · 이용') },
  role: { user: T('일반'), admin: T('관리자', 'blue'), owner: T('최종 관리자', 'amber'), bot: T('봇') },
  'admin_audit.action': {
    role: T('권한 변경', 'amber'), position: T('직책 변경'), department: T('부서 변경'), temp_password: T('임시 비밀번호', 'amber'),
    dept_create: T('부서 추가'), dept_rename: T('부서 이름 변경'), dept_order: T('부서 순서'), dept_delete: T('부서 삭제', 'red'),
    pos_create: T('직책 추가'), pos_rename: T('직책 이름 변경'), pos_level: T('직책 구분 변경', 'amber'), pos_order: T('직책 순서'),
    pos_delete: T('직책 삭제', 'red'), cleanup: T('데이터 정리', 'red'), force_logout: T('강제 로그아웃', 'amber'), trust_revoke: T('인증된 기기 해제', 'amber'), signup_approve: T('가입 승인'), signup_reject: T('가입 거절', 'amber'), chat_flag: T('채팅 신고 처리'), ops_report: T('오류 신고 처리'), banned_word: T('금칙어 바꿈'), user: T('사람 정보 변경'),
  },
  'file_activity.action': {
    upload: T('올리기', 'blue'), create_folder: T('폴더 만들기'), rename: T('이름 바꾸기'), move: T('옮기기'), edit: T('편집 저장'),
    download: T('내려받기'), permission: T('권한 변경', 'amber'), delete: T('휴지통으로', 'red'), restore: T('되살리기', 'green'),
    purge: T('완전 삭제', 'red'), google_trash: T('구글 문서 휴지통', 'red'), google_restore: T('구글 문서 되살리기', 'green'), google_delete: T('구글 문서 삭제', 'red'),
  },
};
// 결재 양식 이름 (approval.js 의 FORMS)
VALUES['approval_docs.form'] = Object.fromEntries(Object.entries(FORMS).map(([k, f]) => [k, T(f.label)]));

// JSON 안의 이름 (결재 입력값 등) — 양식 항목 이름 + 자주 쓰는 것
const JSON_KEYS = {
  from: '부터', to: '까지', start: '시작', end: '끝', reason: '사유', amount: '금액', item: '품목', date: '날짜',
  days: '일수', kind: '종류', type: '종류', name: '이름', size: '크기', oldName: '예전 이름', newName: '새 이름', note: '메모', count: '개수',
};
for (const f of Object.values(FORMS)) for (const field of f.fields ?? []) JSON_KEYS[field.key] ??= field.label;

const BOOL = /^(is_|has_|must|all_day|open|pinned|active|agreed|auto_submitted|inherit_permissions|bot_enabled)/;
const DATE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/;
const BYTES = /(size_bytes|^bytes)$/;

export function columnLabel(table, col) {
  return TABLE_COLUMNS[table]?.[col] ?? COLUMNS[col] ?? col;
}

const pad = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function shortDate(v) {
  const day = v.slice(0, 10);
  const time = v.length > 10 ? v.slice(11, 16) : '';
  const now = new Date();
  if (day === localDay(now)) return time || '오늘';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (day === localDay(y)) return time ? `어제 ${time}` : '어제';
  const md = `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
  const head = day.slice(0, 4) === String(now.getFullYear()) ? md : `${day.slice(0, 4)}. ${md}`;
  return time ? `${head} ${time}` : head;
}
export function ago(v) {
  const t = new Date(v.replace(' ', 'T'));
  if (Number.isNaN(t.getTime())) return '';
  const min = Math.round((Date.now() - t.getTime()) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  if (min < 60 * 24) return `${Math.round(min / 60)}시간 전`;
  return `${Math.round(min / 60 / 24)}일 전`;
}
const fmtBytes = (n) => (n < 1024 ? `${n}B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)}KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)}MB` : `${(n / 1024 ** 3).toFixed(2)}GB`);

function parseJson(v) {
  if (typeof v !== 'string' || !/^[[{]/.test(v)) return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined; // 잘린 값 (표에서는 200자까지만 옴)
  }
}
const jsonKey = (k) => JSON_KEYS[k] ?? k;
const jsonValue = (v) => (v == null ? '-' : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' && v >= 1000 ? v.toLocaleString('ko-KR') : String(v));

// 칸 하나를 보여 줄 모양으로: { text, tone?, ref?, kind: 'null'|'hidden'|'date'|'json'|'chip'|'ref'|'text', lines? }
//   full: 자세히 보기 (날짜는 전체 + '7일 전', JSON 은 줄마다 '이름: 값')
//   note: 서버가 줄마다 덧붙인 말 (결재 차례 → 그 차례 결재자 이름)
export function formatCell(table, column, value, refs, { full = false, note = null } = {}) {
  const col = column.name;
  if (value == null) return { kind: 'null', text: full ? '비어 있음' : '' };
  if (column.hidden) return { kind: 'hidden', text: value };
  const v = String(value);
  if (col === 'current_step' && table === 'approval_docs') return { kind: 'text', text: v === '0' || note === '#done' ? '-' : note ? `${v}차 · ${note}` : `${v}차` };
  // 전결 규칙의 양식 목록 ["*"] · ["vacation", …]
  if (col === 'forms' && table === 'approval_rules') {
    const list = parseJson(v);
    if (Array.isArray(list)) return { kind: 'text', text: list.includes('*') ? '모든 양식' : list.map((k) => FORMS[k]?.label ?? k).join(' · ') };
  }
  const ref = refs?.[col]?.[v];
  if (ref != null) return col === 'username' ? { kind: 'ref', text: v, sub: ref, raw: v } : { kind: 'ref', text: ref, sub: `#${v}`, raw: v };
  const map = VALUES[`${table}.${col}`] ?? (col === 'role' ? VALUES.role : null);
  if (map?.[v]) return { kind: 'chip', text: map[v].label, tone: map[v].tone, raw: v, sub: full && map[v].label !== v ? v : '' };
  if (BOOL.test(col) && (v === '0' || v === '1')) return { kind: 'chip', text: v === '1' ? '예' : '아니오', tone: v === '1' ? 'blue' : 'gray' };
  if (BYTES.test(col) && /^\d+$/.test(v)) return { kind: 'text', text: fmtBytes(Number(v)) };
  if (DATE.test(v)) return full ? { kind: 'date', text: v.slice(0, 16), sub: v.length > 10 ? ago(v) : '' } : { kind: 'date', text: shortDate(v) };
  const json = parseJson(v);
  if (json !== undefined) {
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      const keys = Object.keys(json);
      if (full) return { kind: 'json', lines: keys.map((k) => [jsonKey(k), jsonValue(json[k])]) };
      return { kind: 'json', text: keys.length ? keys.slice(0, 3).map(jsonKey).join(' · ') + (keys.length > 3 ? ' …' : '') : '(빈 값)' };
    }
    if (Array.isArray(json)) return full ? { kind: 'json', lines: json.map((x, i) => [String(i + 1), jsonValue(x)]) } : { kind: 'json', text: `${json.length}개` };
  }
  if (/^[[{]/.test(v) && !full) return { kind: 'json', text: '내용 …' };
  return { kind: 'text', text: v };
}

// 자세히 보기 제목: 그 줄에서 이름 · 제목 같은 칸
const TITLE_COLUMNS = ['title', 'nickname', 'name', 'original_name', 'doc_no', 'label', 'username', 'path', 'job'];
export function rowTitle(columns, row) {
  for (const n of TITLE_COLUMNS) {
    const i = columns.findIndex((c) => c.name === n && !c.hidden);
    if (i >= 0 && row[i]) return String(row[i]);
  }
  return null;
}

// ── 2차: 걸러 보기 · 칸 고르기 · 표 설명 ──

// 상태 같은 칸으로 걸러 보기: 그 표에서 정해 둔 값(VALUES)이 있는 첫 칸 → { col, options: [[값, 이름]] }
const FILTER_ORDER = ['status', 'state', 'kind', 'action', 'reason', 'type', 'level', 'role', 'dir', 'scope', 'job'];
export function filterColumn(table, columns) {
  for (const col of FILTER_ORDER) {
    if (!columns.some((c) => c.name === col && !c.hidden)) continue;
    const map = VALUES[`${table}.${col}`] ?? (col === 'role' ? VALUES.role : null);
    if (map) return { col, options: Object.entries(map).map(([v, x]) => [v, x.label]) };
  }
  return null;
}

// 처음에 숨겨 둘 칸: 내부용 (저장 이름 · 세션 · 키 …) — 숨겨도 자세히 보기에서는 다 보임
const INTERNAL = /^(stored_name|session_id|direct_key|subject_key|series_id|password_hash|refresh_token|signature|image|avatar_url|url|feed_url|metadata|code_verifier)$/;
export const isInternalColumn = (col) => INTERNAL.test(col);

// 처음에 숨겨 둘 칸 (덜 중요): 표마다 + 'xxx_id' 를 이름으로 보여 주면 옆의 'xxx_name' 복사본은 숨김
const LESS = {
  approval_docs: ['form', 'form_values', 'drafter_dept', 'drafter_title', 'room_id', 'final', 'created_at', 'completed_at', 'updated_at'],
  approval_lines: ['user_dept', 'user_title'],
  approval_history: ['user_title', 'rule_id'],
  official_docs: ['year', 'seq', 'org_ref', 'body', 'cc', 'signer', 'due_reminded', 'reply_to', 'updated_at'],
  users: ['work_email', 'office_phone', 'password_changed_at'],
  notices: ['body', 'reminded_at', 'event_start', 'event_end', 'updated_at'],
  calendar_events: ['memo', 'color', 'updated_at'],
  meeting_bookings: ['memo', 'updated_at'],
  weekly_reports: ['done', 'next', 'issue', 'feedback', 'updated_at'],
  ops_reports: ['body', 'reply_unread', 'handled_at'],
};
export function isLessColumn(table, col, names) {
  if (LESS[table]?.includes(col)) return true;
  const m = /^(.+)_name$/.exec(col);
  return Boolean(m && names.includes(`${m[1]}_id`));
}

// 표 한 줄 설명 (데이터 상세 목록)
export const TABLE_DESC = {
  ops_errors: '처리 못 한 서버 오류 (500)', ops_login_failures: '아이디 · IP 별 로그인 실패', ops_realtime_events: '채팅 실시간 연결이 끊긴 때',
  ops_job_runs: '2시간마다 도는 예약 작업 결과', ops_reports: "사용자가 보낸 '문제 신고'", ops_chat_flags: '금칙어에 걸리거나 신고된 메시지',
  users: '계정 · 부서 · 직책 · 권한', departments: '부서 이름 · 순서', positions: '직책 이름 · 구분', password_reset_requests: '비밀번호를 잊어 보낸 요청', signup_requests: '승인을 기다리는 가입 요청',
  admin_audit: '관리자가 바꾼 것 기록', user_signatures: '결재에 쓰는 서명 이미지', user_consents: '가입할 때 약관 · 개인정보 동의',
  rooms: '단체 · 부서 · 1:1 · 봇 방', room_members: '방마다 들어 있는 사람', messages: '채팅 메시지 (본문은 가려요)', message_reactions: '메시지에 단 이모지',
  folders: '드라이브 폴더', files: '드라이브 파일', file_activity: '올리기 · 옮기기 · 지우기 기록', folder_permissions: '폴더마다 누가 무엇을 할 수 있는지', google_files: '드라이브와 연결한 구글 문서',
  bot_index: '봇이 읽은 파일과 결과', file_chunks: '봇이 답할 때 찾는 글 조각',
  notices: '전체 · 부서 공지', notice_reads: '누가 공지를 읽었는지', notice_files: '공지 첨부 파일', notice_stars: '공지 중요 표시',
  approval_docs: '기안한 문서 한 건 = 한 줄', approval_lines: '문서마다 몇 번째로 누가 결재', approval_history: '누가 언제 승인 · 반려했는지', approval_rules: '전결 규칙 (금액 · 부서 · 직책)',
  official_docs: '받은 · 보낸 공문', official_doc_files: '공문 첨부 파일', official_doc_notes: '공문 상태 변화 · 메모',
  meeting_rooms: '회의실 · 정원 · 장비', meeting_bookings: '회의실 예약', meeting_attendees: '예약마다 참석자',
  weekly_reports: '사람마다 주간보고', report_reminders: '주간보고 마감 알림 보낸 기록',
  calendar_events: '캘린더 일정', calendar_event_users: '일정을 공유한 사람', calendar_event_departments: '일정을 공유한 부서', calendar_feeds: '연결한 구글 캘린더 주소', google_accounts: '연결한 구글 계정',
  r2_usage: '날마다 저장소 쓰기 횟수',
};
