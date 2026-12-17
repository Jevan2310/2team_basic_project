// 운영 대시보드 시험 데이터 (관리자 페이지 · 대시보드 탭): (worker 폴더) npm run db:migrate 다음에 npm run seed:ops
// ⚠️ 개발용 (내 컴퓨터의 로컬 DB 에만). 배포 DB 에 넣으려면 일부러 REMOTE=1 을 붙여야 한다
//   운영 기록 표(ops_*, 0017)를 비우고 시험 기록을 다시 넣는다. 시각은 '지금'을 기준으로 (언제 돌려도 최근 기록처럼 보이게)
//   사람 · 방 · 메시지는 이미 있는 것을 골라 씀 (npm run seed:users 를 먼저). 없으면 비워 둠
import { execSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const where = process.env.REMOTE ? '--remote' : '--local';
const ago = (min) => `datetime('now', '+9 hours', '-${min} minutes')`;
const uid = (name) => `(SELECT id FROM users WHERE username = '${name}')`;
const msg = (n) => `(SELECT id FROM messages WHERE deleted_at IS NULL AND type = 'text' ORDER BY id DESC LIMIT 1 OFFSET ${n})`;
const roomOf = (n) => `(SELECT room_id FROM messages WHERE id = ${msg(n)})`;
const userOf = (n) => `(SELECT user_id FROM messages WHERE id = ${msg(n)})`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const rows = [];
const add = (sql) => rows.push(sql);

// 1) 서버 오류 — 오늘 4번 (대부분 드라이브 올리기), 어제 0번, 그 전 며칠에 몇 번
[[65, 'POST', '/api/drive/upload', 'R2 put timeout'], [140, 'POST', '/api/drive/upload', 'R2 put timeout'], [220, 'POST', '/api/drive/upload', 'R2 put timeout'], [300, 'GET', '/api/approvals/12', "Cannot read properties of null (reading 'step')"]]
  .forEach(([m, method, path, message]) => add(`INSERT INTO ops_errors (created_at, method, path, status, message, user_id) VALUES (${ago(m)}, ${q(method)}, ${q(path)}, 500, ${q(message)}, ${uid('test2')});`));
[[60 * 50, 'GET', '/api/documents', 'D1_ERROR: too many SQL variables'], [60 * 75, 'POST', '/api/bot/ask', 'AI timeout']]
  .forEach(([m, method, path, message]) => add(`INSERT INTO ops_errors (created_at, method, path, status, message) VALUES (${ago(m)}, ${q(method)}, ${q(path)}, 500, ${q(message)});`));

// 2) 로그인 실패 — test4 가 5분 동안 8번 (IP 2곳), 그 밖에 드문드문
for (let i = 0; i < 8; i++) add(`INSERT INTO ops_login_failures (created_at, username, ip, reason) VALUES (${ago(20 + Math.round(i * 0.6))}, 'test4', ${q(i % 3 ? '203.0.113.7' : '198.51.100.24')}, 'wrong_password');`);
[[90, 'mlsh', '192.0.2.10', 'wrong_password'], [240, 'hong', '192.0.2.55', 'no_user'], [60 * 26, 'test2', '192.0.2.31', 'wrong_password']]
  .forEach(([m, u, ip, r]) => add(`INSERT INTO ops_login_failures (created_at, username, ip, reason) VALUES (${ago(m)}, ${q(u)}, ${q(ip)}, ${q(r)});`));

// 3) 실시간 연결 끊김 — 최근 10분에 37번 (비정상 1006), 평소에는 한 시간에 몇 번
for (let i = 0; i < 37; i++) add(`INSERT INTO ops_realtime_events (created_at, kind, user_id, code, reason) VALUES (datetime('now', '+9 hours', '-${(i * 16) % 600} seconds'), 'close', ${uid(['test1', 'test2', 'test3', 'test4', 'mlsh'][i % 5])}, 1006, '');`);
for (let i = 0; i < 12; i++) add(`INSERT INTO ops_realtime_events (created_at, kind, user_id, code, reason) VALUES (${ago(30 + i * 25)}, ${i % 4 ? "'close'" : "'error'"}, ${uid(['test1', 'test2', 'test3'][i % 3])}, ${i % 4 ? 1001 : 'NULL'}, '');`);

// 4) 예약 실행 — 2시간마다, 최근 하루치
for (let i = 0; i < 12; i++) {
  const m = 40 + i * 120;
  add(`INSERT INTO ops_job_runs (created_at, job, state, detail) VALUES (${ago(m)}, 'google_sync', ${i === 0 ? "'warn'" : "'ok'"}, ${i === 0 ? q('1명 구글 다시 연결 필요') : q('맞출 문서 없음')});`);
  add(`INSERT INTO ops_job_runs (created_at, job, state, detail) VALUES (${ago(m)}, 'document_due', 'ok', ${i === 0 ? q('회신 기한 알림 1건') : q('알릴 공문 없음')});`);
  add(`INSERT INTO ops_job_runs (created_at, job, state, detail) VALUES (${ago(m)}, 'report_deadline', 'ok', ${q('마감 전이라 할 일 없음')});`);
}

// 5) 오류 신고
[[35, 'test2', '드라이브', '파일을 올리면 계속 돌기만 해요', '20MB 넘는 PPT 를 올리면 진행 표시만 돌고 끝나지 않아요.', 'new'],
 [60 * 20, 'test3', '채팅', '채팅이 가끔 늦게 떠요', '점심 지나고 메시지가 몇 초 늦게 보여요.', 'doing'],
 [60 * 47, 'test4', '결재', '결재 서명이 흐리게 나와요', 'PDF 로 받으면 서명 이미지가 흐려요.', 'doing'],
 [60 * 72, 'test1', '설정', '다크 모드에서 글씨가 안 보여요', '프로필 화면 일부 글씨가 배경과 같은 색이에요.', 'done']]
  .forEach(([m, u, page, title, body, state]) => add(
    `INSERT INTO ops_reports (created_at, user_id, user_name, page, title, body, state, handled_by, handled_at)
     VALUES (${ago(m)}, ${uid(u)}, COALESCE((SELECT nickname FROM users WHERE username = ${q(u)}), ${q(u)}), ${q(page)}, ${q(title)}, ${q(body)}, ${q(state)},
             ${state === 'new' ? 'NULL' : uid('admin')}, ${state === 'new' ? 'NULL' : ago(m - 30)});`));

// 6) 채팅에서 확인할 메시지 — 이미 있는 최근 메시지에 걸어 둠 (본문은 복사하지 않음)
[[30, 0, 'profanity', '금칙어: 욕설', 'new'], [62, 2, 'report', '신고: 개인정보 노출 (전화번호)', 'new'], [60 * 18, 5, 'profanity', '금칙어: 비방', 'done']]
  .forEach(([m, n, kind, reason, state]) => add(
    `INSERT INTO ops_chat_flags (created_at, message_id, room_id, user_id, kind, reason, state, handled_by, handled_at)
     SELECT ${ago(m)}, ${msg(n)}, ${roomOf(n)}, ${userOf(n)}, ${q(kind)}, ${q(reason)}, ${q(state)}, ${state === 'done' ? uid('admin') : 'NULL'}, ${state === 'done' ? ago(m - 20) : 'NULL'}
      WHERE ${msg(n)} IS NOT NULL;`));

const sql = [
  'DELETE FROM ops_errors;', 'DELETE FROM ops_login_failures;', 'DELETE FROM ops_realtime_events;',
  'DELETE FROM ops_job_runs;', 'DELETE FROM ops_reports;', 'DELETE FROM ops_chat_flags;',
  ...rows,
].join('\n');

// SQL 은 임시 파일로 넘긴다 (윈도에서 npx 는 셸로 실행돼 --command 의 따옴표가 깨짐)
const file = join(tmpdir(), `seed-ops-${process.pid}.sql`);
writeFileSync(file, sql);
try {
  execSync(`npx wrangler d1 execute teamtalk ${where} --file "${file}"`, { stdio: ['ignore', 'ignore', 'inherit'] });
} finally {
  rmSync(file, { force: true });
}
console.log(`운영 시험 데이터: ${rows.length}줄 넣음 (오류 · 로그인 실패 · 연결 끊김 · 예약 실행 · 오류 신고 · 채팅 확인)`);
