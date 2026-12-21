import { pool } from '../../lib/db.js';
import { limits } from '../../lib/r2Guard.js';

// 관리자 페이지 '데이터' 탭 (최종 관리자만, 2026-12-11) — 현황 + 보기 + 정해 둔 정리
//   보기는 읽기 전용. 비밀번호 해시 · 토큰 · 서명 이미지 같은 칸은 가려서 보냄
//   고치기 · 지우기는 각 기능 화면에서 (연결된 데이터가 어긋나지 않게). 여기서는 아래 CLEANUPS 만

// 표마다 화면에 보일 이름 · 묶음. 목록에 없는 새 표는 '기타'로 (이름은 표 이름 그대로)
//   2026-12-21: 화면 왼쪽 표 목록용으로 기능별로 잘게 (업무 → 공지 · 결재 · 공문 · 회의실 · 주간보고, 계정 → 계정 · 보안).
//   묶음 안에서는 묶음 이름을 빼고 짧게 ('회의실 › 예약'), 적은 순서 = 화면 순서
const TABLES = {
  ops_errors: ['서버 오류', '운영'],
  ops_login_failures: ['로그인 실패', '운영'],
  ops_realtime_events: ['채팅 연결 끊김', '운영'],
  ops_job_runs: ['예약 실행', '운영'],
  ops_reports: ['오류 신고', '운영'],
  ops_chat_flags: ['채팅 신고 · 금칙어', '운영'],
  users: ['사람', '계정'],
  departments: ['부서', '계정'],
  positions: ['직책', '계정'],
  signup_requests: ['가입 요청', '계정'],
  user_consents: ['약관 동의 기록', '계정'],
  user_signatures: ['결재 서명', '계정'],
  password_reset_requests: ['비밀번호 찾기 요청', '계정'],
  login_logs: ['로그인 기록', '보안'],
  trusted_browsers: ['인증된 기기', '보안'],
  passkeys: ['패스키', '보안'],
  otp_recovery_codes: ['OTP 복구 코드', '보안'],
  email_codes: ['메일 인증 코드', '보안'],
  passkey_challenges: ['패스키 확인 요청', '보안'],
  rooms: ['채팅방', '채팅'],
  room_members: ['참여자', '채팅'],
  messages: ['메시지', '채팅'],
  message_reactions: ['반응', '채팅'],
  banned_words: ['금칙어 (바꾼 것만)', '채팅'],
  folders: ['폴더', '드라이브'],
  files: ['파일', '드라이브'],
  folder_permissions: ['폴더 권한', '드라이브'],
  google_files: ['구글 문서 연결', '드라이브'],
  file_activity: ['활동 기록', '드라이브'],
  notices: ['공지 글', '공지'],
  notice_reads: ['읽음', '공지'],
  notice_stars: ['중요 표시', '공지'],
  notice_files: ['첨부', '공지'],
  approval_docs: ['결재 문서', '결재'],
  approval_lines: ['결재선', '결재'],
  approval_history: ['처리 이력', '결재'],
  approval_rules: ['전결 규칙', '결재'],
  official_docs: ['공문', '공문'],
  official_doc_notes: ['기록', '공문'],
  official_doc_files: ['첨부', '공문'],
  meeting_rooms: ['회의실', '회의실'],
  meeting_bookings: ['예약', '회의실'],
  meeting_attendees: ['참석자', '회의실'],
  weekly_reports: ['주간보고', '주간보고'],
  report_reminders: ['알림', '주간보고'],
  calendar_events: ['일정', '캘린더'],
  calendar_event_departments: ['공유(부서)', '캘린더'],
  calendar_event_users: ['공유(사람)', '캘린더'],
  calendar_feeds: ['구글 캘린더 주소', '캘린더'],
  google_accounts: ['구글 계정 연결', '캘린더'],
  google_lost_links: ['구글 연결 끊김 알림', '캘린더'],
  bot_index: ['문서 목록', 'AI 봇'],
  file_chunks: ['문서 조각', 'AI 봇'],
  admin_audit: ['관리자 작업 기록', '시스템'],
  app_settings: ['관리자 설정 값', '시스템'],
  r2_usage: ['저장소 쓰기 횟수', '시스템'],
};
const ORDER = Object.keys(TABLES);
const AREAS = ['운영', '계정', '보안', '채팅', '드라이브', '공지', '결재', '공문', '회의실', '주간보고', '캘린더', 'AI 봇', '시스템', '기타'];
// 가릴 칸: 비밀(해시 · 토큰 · 비밀 주소)은 '•••', 본인에게만 보이는 연락처(핸드폰 · 구글 메일)는 '(본인만)', 서명 이미지는 '(이미지)'
const SECRET = /(password_hash|_hash$|token|session_id|secret|refresh|code_verifier|ical_url|feed_url|^url$)/i;
const PRIVATE = /^(mobile_phone|google_email)$/i;
const IMAGE = /(signature|image|avatar_data)/i;
// 본문 가림 (2026-12-16 결정): 메시지 본문(대화 내용) · 봇 문서 조각(드라이브 문서 본문) — 필요하면 그 채팅방 · 드라이브에서 확인
const BODY = { messages: [/^content$/i, '(대화 내용)'], file_chunks: [/^content$/i, '(문서 내용)'] };

// 보여 줄 표 이름들 (DB 에서 직접 읽음 — 새 표도 자동으로). 내부 표 · 검색용 보조 표는 뺌
async function tableNames() {
  const [rows] = await pool.query(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND substr(name, 1, 8) <> '_tenant_' AND substr(name, 1, 2) <> '__'", // _tenant_*: 회사 DB 관리용 (멀티 테넌시, 2026-12-18) · __*: 실행 환경 내부 표 (로컬 __miniflare_do_name)
  );
  const virtual = rows.filter((r) => /^CREATE VIRTUAL/i.test(r.sql ?? '')).map((r) => r.name);
  return rows.map((r) => r.name).filter((n) => !virtual.includes(n) && !virtual.some((v) => n.startsWith(`${v}_`)));
}

// GET /api/admin/data → { db: { bytes }, storage: { bytes, maxBytes, writesToday, maxWritesPerDay }, tables: [{ name, label, area, rows }] }
export async function dataOverview() {
  const names = await tableNames();
  const tables = [];
  let dbBytes = null;
  // 표마다 COUNT 를 한 번에: 한 줄에 표마다 칸 하나 (표가 40개쯤이라 하나씩 물으면 40번 왕복,
  //   UNION ALL 로 이으면 D1 의 'too many terms in compound SELECT' 제한에 걸림)
  const [[row], meta] = await pool.query(`SELECT ${names.map((name, i) => `(SELECT COUNT(*) FROM "${name}") AS c${i}`).join(', ')}`);
  dbBytes = meta?.size_after ?? null; // D1 이 쿼리마다 DB 크기를 알려 줌 (PRAGMA page_count 는 막혀 있음)
  names.forEach((name, i) => {
    const [label, area] = TABLES[name] ?? [name, '기타'];
    tables.push({ name, label, area, rows: Number(row[`c${i}`]) });
  });
  const at = (n) => (ORDER.includes(n) ? ORDER.indexOf(n) : ORDER.length);
  tables.sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || at(a.name) - at(b.name) || a.name.localeCompare(b.name));
  const [[used]] = await pool.query(
    "SELECT (SELECT COALESCE(SUM(size_bytes), 0) FROM files) AS fileBytes, (SELECT COUNT(*) FROM files) AS files, (SELECT COUNT(*) FROM files WHERE deleted_at IS NOT NULL) AS trashed, (SELECT COALESCE(writes, 0) FROM r2_usage WHERE day = ?) AS writes",
    [new Date().toISOString().slice(0, 10)],
  );
  const { maxBytes, maxWritesPerDay } = limits();
  return {
    db: { bytes: dbBytes },
    storage: { bytes: Number(used.fileBytes), files: Number(used.files), trashed: Number(used.trashed), maxBytes, writesToday: Number(used.writes ?? 0), maxWritesPerDay },
    tables,
  };
}

// GET /api/admin/data/tables/:name?offset&limit&q&sort&dir&days&f → { table, label, columns, rows, rowids, refs, dateColumn, total, offset, limit }
// 기본은 최근에 들어온 줄부터 (rowid 큰 것부터). q: 가리지 않는 칸에서 글자 찾기
//   sort · dir: 그 칸으로 정렬 (asc | desc) · days: 날짜 칸(dateColumn)이 최근 N일 (0 = 오늘) · f: 'status:진행' 처럼 한 칸 값으로 걸러 보기
//   refs: 다른 표를 가리키는 칸(외래 키)의 값 → 이름 { user_id: { '5': '관리자' } } — 화면이 '관리자 #5' 로 보여 줌
//   rowids: 줄마다 rowid — 줄을 누르면 tableRow 로 그 줄 전체를 다시 받음 (여기 값은 200자에서 자름)
export async function tableRows(name, { offset = 0, limit = 30, q = '', sort = '', dir = 'desc', days = null, mins = null, f = '' } = {}) {
  if (!(await tableNames()).includes(name)) return null;
  const columns = await columnsOf(name);
  const visible = new Set(columns.filter((c) => !c.hidden).map((c) => c.name));
  const searchable = columns.filter((c) => !c.hidden);
  const conds = [];
  const args = [];
  const word = String(q ?? '').trim().slice(0, 50);
  if (word && searchable.length) {
    conds.push(`(${searchable.map((c) => `CAST("${c.name}" AS TEXT) LIKE ?`).join(' OR ')})`);
    args.push(...searchable.map(() => `%${word}%`));
  }
  const dateColumn = DATE_COLUMNS.find((n) => visible.has(n)) ?? columns.find((c) => visible.has(c.name) && /_at$/.test(c.name))?.name ?? null;
  const nDays = days == null || days === '' ? null : Math.max(0, Math.min(3650, Number(days) || 0));
  if (dateColumn && nDays != null) {
    conds.push(`"${dateColumn}" >= ${nDays === 0 ? "date('now', '+9 hours')" : `date('now', '+9 hours', '-${nDays} days')`}`);
  }
  const nMins = mins == null || mins === '' ? null : Math.max(1, Math.min(1440, Number(mins) || 0));
  if (dateColumn && nMins) conds.push(`"${dateColumn}" >= datetime('now', '+9 hours', '-${nMins} minutes')`);
  // f: 'status:진행' 또는 'status:error|unsupported' (여러 값 중 하나)
  const [fCol, ...fRest] = String(f ?? '').split(':');
  if (fCol && visible.has(fCol) && fRest.length) {
    const vals = fRest.join(':').slice(0, 200).split('|').slice(0, 10);
    conds.push(`CAST("${fCol}" AS TEXT) IN (${vals.map(() => '?').join(', ')})`);
    args.push(...vals);
  }
  if (args.length > 90) return { error: '칸이 너무 많아 찾기를 할 수 없어요.' }; // D1 은 값 100개까지
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const order = visible.has(sort) ? `"${sort}" ${dir === 'asc' ? 'ASC' : 'DESC'}, rowid DESC` : 'rowid DESC';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM "${name}" ${where}`, args);
  const [[{ all }]] = where ? await pool.query(`SELECT COUNT(*) AS "all" FROM "${name}"`) : [[{ all: total }]]; // 걸러 보기 전 전체 ('11줄 중 4줄')
  const [rows] = await pool.query(`SELECT rowid AS "__rowid", * FROM "${name}" ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, [...args, limit, offset]);
  return {
    table: name,
    label: TABLES[name]?.[0] ?? name,
    area: TABLES[name]?.[1] ?? '기타', // 오른쪽 표 머리 '회의실 › 예약' (2026-12-21)
    columns,
    rows: rows.map((r) => columns.map((c) => cell(c, r[c.name], 200))),
    rowids: rows.map((r) => Number(r.__rowid)),
    refs: await refsFor(name, columns, rows),
    notes: await notesFor(name, rows),
    dateColumn,
    total: Number(total),
    all: Number(all),
    offset,
    limit,
  };
}
// 칸 값만으로는 알 수 없는 것을 줄마다 덧붙임 { 칸: { rowid: '덧붙일 말' } }
//   결재 문서의 결재 차례: '1' → 화면에서 '1차 · 김테스트' (그 차례 결재자 = approval_lines)
const DONE_STEP = '#done'; // 화면(dataLabels.js)에서 '-' 로 보임
async function notesFor(name, rows) {
  if (name !== 'approval_docs' || !rows.length) return {};
  const ids = rows.map((r) => r.id).filter((v) => v != null);
  if (!ids.length) return {};
  const [lines] = await pool.query('SELECT doc_id, step, user_name FROM approval_lines WHERE doc_id IN (?)', [ids]);
  const who = Object.fromEntries(lines.map((l) => [`${l.doc_id}:${l.step}`, l.user_name]));
  const step = {};
  for (const r of rows) {
    if (r.status && r.status !== '진행') step[r.__rowid] = DONE_STEP; // 승인 · 반려 · 회수 · 임시: 기다리는 차례 없음
    else if (r.current_step && who[`${r.id}:${r.current_step}`]) step[r.__rowid] = who[`${r.id}:${r.current_step}`];
  }
  return { current_step: step };
}

// 기간으로 걸러 볼 날짜 칸 (앞에 있는 것부터)
const DATE_COLUMNS = ['created_at', 'date', 'day', 'start_date', 'indexed_at', 'connected_at', 'agreed_at'];

// GET /api/admin/data/tables/:name/rows/:rowid → { table, label, columns, row: […], refs } — 자세히 보기 (값을 길게, 가리는 칸은 그대로 가림)
export async function tableRow(name, rowid) {
  if (!(await tableNames()).includes(name)) return null;
  const columns = await columnsOf(name);
  const [[row]] = await pool.query(`SELECT * FROM "${name}" WHERE rowid = ?`, [rowid]);
  if (!row) return null;
  return { table: name, label: TABLES[name]?.[0] ?? name, columns, row: columns.map((c) => cell(c, row[c.name], 5000)), refs: await refsFor(name, columns, [row]), notes: await notesFor(name, [{ ...row, __rowid: rowid }]) };
}

// GET /api/admin/data/search?q= → { q, results: [{ name, label, area, count }] } (2026-12-21)
// 모든 표에서 데이터 찾기: 표마다 찾는 말이 들어간 줄 수 (왼쪽 표 목록의 '데이터에서 찾음'). 2글자부터.
// 표 안 찾기(tableRows q)와 같은 규칙 — 가린 칸(비밀 · 본인만 · 이미지 · 대화 · 문서 내용)은 찾지 않음 → 줄 수로도 새지 않게
export async function searchAll(q) {
  const word = String(q ?? '').trim().slice(0, 50);
  if ([...word].length < 2) return { q: word, results: [] };
  const results = [];
  for (const name of await tableNames()) {
    const searchable = (await columnsOf(name)).filter((c) => !c.hidden);
    if (!searchable.length) continue;
    const [[{ n }]] = await pool.query(
      `SELECT COUNT(*) AS n FROM "${name}" WHERE ${searchable.map((c) => `CAST("${c.name}" AS TEXT) LIKE ?`).join(' OR ')}`,
      searchable.map(() => `%${word}%`),
    );
    if (Number(n) > 0) {
      const [label, area] = TABLES[name] ?? [name, '기타'];
      results.push({ name, label, area, count: Number(n) });
    }
  }
  const at = (n) => (ORDER.includes(n) ? ORDER.indexOf(n) : ORDER.length);
  results.sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || at(a.name) - at(b.name) || a.name.localeCompare(b.name));
  return { q: word, results };
}

async function columnsOf(name) {
  const [info] = await pool.query(`PRAGMA table_info("${name}")`);
  return info.map((c) => ({ name: c.name, type: c.type || '', hidden: SECRET.test(c.name) ? 'secret' : PRIVATE.test(c.name) ? 'private' : IMAGE.test(c.name) ? 'image' : BODY[name]?.[0].test(c.name) ? 'body' : null, ...(BODY[name]?.[0].test(c.name) ? { mask: BODY[name][1] } : {}) }));
}

function cell(c, v, max) {
  if (v == null) return null;
  if (c.hidden === 'secret') return '•••';
  if (c.hidden === 'private') return '(본인만)';
  if (c.hidden === 'image') return '(이미지)';
  if (c.hidden === 'body') return c.mask;
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// 다른 표를 가리키는 칸 → 그 표의 이름 칸 (사람: nickname, 방 · 폴더: name, 파일: original_name, 결재 · 공문: title …)
//   메시지 표는 본문뿐이라 이름으로 바꾸지 않음. 외래 키가 아니어도 'username' 칸은 사람 이름을 붙임 (로그인 실패 기록 등)
const NAME_COLUMNS = ['nickname', 'name', 'title', 'original_name', 'doc_no', 'label', 'username'];
const NO_REF = new Set(['messages']);
async function refsFor(name, columns, rows) {
  if (!rows.length) return {};
  const shown = new Set(columns.filter((c) => !c.hidden).map((c) => c.name));
  const [fks] = await pool.query(`PRAGMA foreign_key_list("${name}")`);
  const plan = fks.filter((f) => shown.has(f.from) && !NO_REF.has(f.table)).map((f) => ({ col: f.from, table: f.table, to: f.to || 'id' }));
  if (name !== 'users' && shown.has('username')) plan.push({ col: 'username', table: 'users', to: 'username', show: 'nickname' });
  const refs = {};
  const nameCol = {};
  for (const p of plan) {
    if (!(p.table in nameCol)) {
      const [info] = await pool.query(`PRAGMA table_info("${p.table}")`);
      const have = info.map((c) => c.name);
      nameCol[p.table] = NAME_COLUMNS.find((n) => have.includes(n)) ?? null;
    }
    const show = p.show ?? nameCol[p.table];
    if (!show || show === p.to) continue; // 부서 · 직책처럼 이미 이름으로 가리키는 칸
    const values = [...new Set(rows.map((r) => r[p.col]).filter((v) => v != null))].slice(0, 90);
    if (!values.length) continue;
    const [found] = await pool.query(`SELECT "${p.to}" AS k, "${show}" AS v FROM "${p.table}" WHERE "${p.to}" IN (?)`, [values]);
    refs[p.col] = Object.fromEntries(found.map((f) => [String(f.k), String(f.v)]));
  }
  return refs;
}

// ── 정리 작업 (정해 둔 것만) ── count: 지울 줄 수 SQL, run: 지우는 SQL
//   드라이브 활동 중 '휴지통으로 보냄' 기록은 남김 — 구글 문서를 되살릴 때 그 기록을 씀 (googleFiles.js)
export const CLEANUPS = [
  {
    key: 'resolved-resets',
    label: '처리된 비밀번호 찾기 요청',
    desc: '임시 비밀번호를 만들어 준(처리한) 요청 기록',
    where: 'FROM password_reset_requests WHERE resolved_at IS NOT NULL',
  },
  {
    key: 'old-drive-activity',
    label: '90일 지난 드라이브 활동 기록',
    desc: "올리기 · 이름 바꾸기 · 옮기기 등 (휴지통 관련 기록은 남김)",
    where: "FROM file_activity WHERE created_at < datetime('now', '+9 hours', '-90 days') AND action NOT IN ('delete', 'google_trash', 'google_delete')",
  },
  {
    key: 'old-bookings',
    label: '180일 지난 회의실 예약',
    desc: '끝난 지 반년이 넘은 예약과 그 참석자 기록',
    where: "FROM meeting_bookings WHERE date < date('now', '+9 hours', '-180 days')",
  },
  {
    key: 'old-r2-usage',
    label: '두 달 지난 저장소 쓰기 횟수',
    desc: '하루마다 센 R2 쓰기 횟수 (오늘 · 최근 기록은 남김)',
    where: "FROM r2_usage WHERE day < date('now', '-62 days')",
  },
];

// 운영 기록(ops_*)은 사람이 누르지 않아도 예약 실행(2시간마다, index.js scheduled)에서 자동으로 지움
//   오류 · 로그인 성공/실패 기록: 90일, 연결 끊김 · 예약 실행 결과: 30일, 처리 끝난 신고: 180일
export const AUTO_CLEANUPS = [
  "FROM ops_errors WHERE created_at < datetime('now', '+9 hours', '-90 days')",
  "FROM ops_login_failures WHERE created_at < datetime('now', '+9 hours', '-90 days')",
  "FROM login_logs WHERE created_at < datetime('now', '+9 hours', '-90 days')",
  "FROM ops_realtime_events WHERE created_at < datetime('now', '+9 hours', '-30 days')",
  "FROM ops_job_runs WHERE created_at < datetime('now', '+9 hours', '-30 days')",
  "FROM ops_reports WHERE state = 'done' AND created_at < datetime('now', '+9 hours', '-180 days')",
  "FROM ops_chat_flags WHERE state <> 'new' AND created_at < datetime('now', '+9 hours', '-180 days')", // 확인 끝난 것 (0026)
];
export async function autoCleanupOps() {
  let deleted = 0;
  for (const where of AUTO_CLEANUPS) {
    const [res] = await pool.query(`DELETE ${where}`);
    deleted += Number(res.affectedRows ?? 0);
  }
  return deleted;
}

export async function cleanupList() {
  const out = [];
  for (const c of CLEANUPS) {
    const [[row]] = await pool.query(`SELECT COUNT(*) AS n ${c.where}`);
    out.push({ key: c.key, label: c.label, desc: c.desc, count: Number(row.n) });
  }
  return out;
}

export async function runCleanup(key) {
  const c = CLEANUPS.find((x) => x.key === key);
  if (!c) return null;
  const [res] = await pool.query(`DELETE ${c.where}`);
  return { label: c.label, deleted: Number(res.affectedRows ?? 0) };
}
