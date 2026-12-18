import { pool } from '../../lib/db.js';
import { limits } from '../../lib/r2Guard.js';
import { realtimeStub } from '../../realtime/io.js';
import { usageToday } from '../bot/budget.js';
import { aiEnabled, provider } from '../bot/llm.js';

// 관리자 페이지 '대시보드' 탭 (관리자 이상, 2026-12-16) — 운영에 필요한 숫자를 한 번에
//   GET /api/admin/ops → { at, alerts, services, kpis, week, topRooms, chatFlags, approvalsStuck, bot, jobs, security, reports, errors, storage }
//   데이터 탭(admin.data.js)과 같은 DB 를 읽어 요약만. 자세히 보기는 화면에서 데이터 탭 · 로그 탭 · 각 기능 화면으로 연결
//   운영 기록 표(ops_*, 0017)는 아직 기록 코드가 없어 시험 데이터(npm run seed:ops)로만 채워짐
//   채팅 본문은 보내지 않음 (걸린 사유 · 방 · 쓴 사람만). 예외: 사용자가 신고한 메시지는 신고한 때의 글(excerpt, 0024)과 신고한 사람을 보냄

const NOW = "datetime('now', '+9 hours')";
const TODAY = "date('now', '+9 hours')";
const since = (expr) => `datetime('now', '+9 hours', '${expr}')`;
const n = (v) => Number(v ?? 0);
const kstDay = (offsetDays = 0) => new Date(Date.now() + 9 * 3600e3 - offsetDays * 86400e3).toISOString().slice(0, 10);
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const worst = (states) => (states.includes('critical') ? 'critical' : states.includes('warn') ? 'warn' : 'ok');
const JOB_LABEL = { google_sync: '구글 문서 맞추기', report_deadline: '주간보고 마감 자동 제출', document_due: '공문 회신 기한 알림' };
const TYPE_LABEL = { group: '단체', department: '부서', direct: '1:1', bot: '봇' };

export async function opsSummary() {
  const t0 = Date.now();
  const [[counts]] = await pool.query(`SELECT
      (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL AND created_at >= ${TODAY}) AS msgToday,
      (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL AND created_at >= date('now', '+9 hours', '-1 day') AND created_at < ${TODAY}) AS msgYesterday,
      (SELECT COUNT(DISTINCT room_id) FROM messages WHERE deleted_at IS NULL AND created_at >= ${TODAY}) AS roomsToday,
      (SELECT COUNT(DISTINCT room_id) FROM messages WHERE deleted_at IS NULL AND created_at >= date('now', '+9 hours', '-1 day') AND created_at < ${TODAY}) AS roomsYesterday,
      (SELECT COUNT(*) FROM messages m JOIN rooms r ON r.id = m.room_id JOIN users u ON u.id = m.user_id
        WHERE m.deleted_at IS NULL AND m.created_at >= ${TODAY} AND u.role <> 'bot' AND (r.type = 'bot' OR m.content LIKE '%@봇%')) AS botCalls,
      (SELECT COUNT(*) FROM users WHERE role <> 'bot') AS people,
      (SELECT COUNT(*) FROM approval_docs WHERE status = '진행') AS apprPending,
      (SELECT COUNT(*) FROM official_docs WHERE status IN ('접수', '검토중', '작성중')) AS docsOpen,
      (SELECT COUNT(*) FROM official_docs WHERE status IN ('접수', '검토중', '작성중') AND due_date IS NOT NULL AND due_date <= date('now', '+9 hours', '+3 days')) AS docsDue,
      (SELECT COUNT(*) FROM ops_reports WHERE state <> 'done') AS reportsOpen,
      (SELECT COUNT(*) FROM password_reset_requests WHERE resolved_at IS NULL) AS resetsOpen,
      (SELECT COUNT(*) FROM ops_reports WHERE created_at >= ${TODAY}) AS reportsToday,
      (SELECT COUNT(*) FROM ops_errors WHERE created_at >= ${TODAY}) AS errToday,
      (SELECT COUNT(*) FROM ops_errors WHERE created_at >= date('now', '+9 hours', '-1 day') AND created_at < ${TODAY}) AS errYesterday,
      (SELECT COUNT(*) FROM ops_realtime_events WHERE created_at >= ${since('-10 minutes')} AND (code IS NULL OR code <> 1000)) AS rtNow,
      (SELECT COUNT(*) FROM ops_realtime_events WHERE created_at >= ${since('-1 day')} AND created_at < ${since('-10 minutes')} AND (code IS NULL OR code <> 1000)) AS rtDay,
      (SELECT COUNT(*) FROM ops_chat_flags WHERE state = 'new') AS flagsNew,
      (SELECT COUNT(*) FROM files WHERE deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM bot_index b WHERE b.file_id = files.id)) AS botNotIndexed,
      (SELECT MAX(indexed_at) FROM bot_index) AS botLastIndexed,
      (SELECT COALESCE(SUM(size_bytes), 0) FROM files) AS fileBytes,
      (SELECT COALESCE(writes, 0) FROM r2_usage WHERE day = ?) AS writesToday,
      (SELECT COUNT(*) FROM users WHERE role <> 'bot' AND password_changed_at IS NOT NULL AND password_changed_at < ${since('-90 days')}) AS pwOld`,
    [new Date().toISOString().slice(0, 10)],
  );
  const dbMs = Date.now() - t0;

  const [weekRows] = await pool.query(
    `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM messages WHERE deleted_at IS NULL AND created_at >= date('now', '+9 hours', '-6 days') GROUP BY day`,
  );
  const [topRooms] = await pool.query(
    `SELECT r.id, r.name, r.type, COUNT(*) AS n FROM messages m JOIN rooms r ON r.id = m.room_id
      WHERE m.deleted_at IS NULL AND m.created_at >= ${TODAY} GROUP BY r.id ORDER BY n DESC LIMIT 5`,
  );
  const [stuck] = await pool.query(
    `SELECT * FROM (
       SELECT d.id, d.doc_no, d.title, d.drafter_name, l.user_name AS waiting_name, d.current_step AS step,
              CAST(julianday(${NOW}) - julianday(COALESCE((SELECT MAX(h.created_at) FROM approval_history h WHERE h.doc_id = d.id), d.submitted_at, d.created_at)) AS INTEGER) AS days
         FROM approval_docs d LEFT JOIN approval_lines l ON l.doc_id = d.id AND l.step = d.current_step
        WHERE d.status = '진행')
      WHERE days >= 3 ORDER BY days DESC LIMIT 8`,
  );
  const [botStatus] = await pool.query('SELECT status, COUNT(*) AS n FROM bot_index GROUP BY status');
  const [botFailed] = await pool.query(
    `SELECT b.file_id AS fileId, b.name, b.status, b.indexed_at AS at, f.folder_id AS folderId
       FROM bot_index b LEFT JOIN files f ON f.id = b.file_id
      WHERE b.status IN ('error', 'unsupported') ORDER BY b.indexed_at DESC LIMIT 5`,
  );
  const [jobs] = await pool.query(
    `SELECT job, state, detail, created_at AS at FROM ops_job_runs r WHERE id = (SELECT id FROM ops_job_runs WHERE job = r.job ORDER BY created_at DESC, id DESC LIMIT 1) ORDER BY job`,
  );
  const [loginBursts] = await pool.query(
    `SELECT username, COUNT(*) AS n, COUNT(DISTINCT ip) AS ips, MAX(created_at) AS at,
            SUM(CASE WHEN created_at >= ${since('-60 minutes')} THEN 1 ELSE 0 END) AS hour
       FROM ops_login_failures WHERE created_at >= ${since('-1 day')} GROUP BY username ORDER BY hour DESC, n DESC LIMIT 6`,
  );
  const [resets] = await pool.query(
    `SELECT r.created_at AS at, u.username, u.nickname FROM password_reset_requests r JOIN users u ON u.id = r.user_id
      WHERE r.resolved_at IS NULL ORDER BY r.id DESC LIMIT 5`,
  );
  const [tempPw] = await pool.query(
    `SELECT created_at AS at, actor_name AS who, target FROM admin_audit WHERE action = 'temp_password' AND created_at >= ${since('-3 days')} ORDER BY id DESC LIMIT 3`,
  );
  const [flags] = await pool.query(
    `SELECT f.id, f.created_at AS at, f.kind, f.reason, f.state, f.room_id AS roomId, f.message_id AS messageId,
            r.name AS room, COALESCE(u.nickname, '알 수 없음') AS who, f.excerpt, rp.nickname AS reporter
       FROM ops_chat_flags f LEFT JOIN rooms r ON r.id = f.room_id LEFT JOIN users u ON u.id = f.user_id
       LEFT JOIN users rp ON rp.id = f.reporter_id
      WHERE f.state = 'new'
      ORDER BY f.created_at DESC LIMIT 6`, // 확인 중인 것만 (확인한 것은 데이터 탭, 0026)
  );
  const [reports] = await pool.query(
    `SELECT id, created_at AS at, user_name AS who, page, title, body, state, reply FROM ops_reports
      WHERE state <> 'done' ORDER BY (state = 'doing'), created_at DESC LIMIT 8`, // 처리 완료 전인 것만, 확인 전이 먼저 (처리한 것은 데이터 탭, 0028)
  );
  const [errPaths] = await pool.query(
    `SELECT method, path, COUNT(*) AS n, MAX(created_at) AS at FROM ops_errors WHERE created_at >= ${TODAY} GROUP BY method, path ORDER BY n DESC LIMIT 5`,
  );

  // 실시간 서버(Durable Object)에 지금 접속 수 · AI 사용량을 물음 (안 되면 '알 수 없음')
  const stub = (() => {
    try {
      return realtimeStub();
    } catch {
      return null;
    }
  })();
  const [live, aiUse] = await Promise.all([
    stub ? Promise.resolve().then(() => stub.stats()).catch(() => null) : null, // 회사 객체 안이면 바로, 밖이면 RPC
    provider() === 'gemma' ? usageToday().catch(() => null) : null, // 계정 전체 (플랫폼 공용 DB, 2026-12-18)
  ]);

  // ── 서비스 상태 ──
  const { maxBytes, maxWritesPerDay } = limits();
  const storagePct = maxBytes ? Math.round((n(counts.fileBytes) / maxBytes) * 100) : 0;
  const writesPct = maxWritesPerDay ? Math.round((n(counts.writesToday) / maxWritesPerDay) * 100) : 0;
  const rtBase = Math.round(n(counts.rtDay) / 143); // 지난 하루를 10분 칸으로 나눈 평균
  const rtState = n(counts.rtNow) >= 20 ? 'critical' : n(counts.rtNow) >= 8 ? 'warn' : 'ok';
  const loginWorst = loginBursts[0];
  const loginState = n(loginWorst?.hour) >= 5 ? 'critical' : n(loginWorst?.hour) >= 3 ? 'warn' : 'ok';
  const aiPct = aiUse?.limit ? Math.round((aiUse.used / aiUse.limit) * 100) : null;
  const botState = !aiEnabled() ? 'warn' : aiPct != null && aiPct >= 100 ? 'critical' : aiPct != null && aiPct >= 80 ? 'warn' : 'ok';
  const lastJobAt = jobs.map((j) => j.at).sort().at(-1);
  const jobsStale = !lastJobAt || lastJobAt < kstStamp(-3 * 3600e3);
  const jobState = jobsStale ? 'warn' : worst(jobs.map((j) => j.state));
  const storageState = storagePct >= 95 || writesPct >= 95 ? 'critical' : storagePct >= 80 || writesPct >= 80 ? 'warn' : 'ok';

  const services = [
    { key: 'server', label: '서버 · DB', state: dbMs > 1500 ? 'warn' : 'ok', detail: `DB 응답 ${dbMs}ms`, source: '✅ 이 API 가 DB 를 읽은 시간' },
    { key: 'realtime', label: '실시간 채팅', state: rtState, detail: `끊김 ${n(counts.rtNow)}번 / 10분 (평소 ${rtBase}번)`, source: '🧪 ops_realtime_events', link: 'data:ops_realtime_events?mins=10' },
    { key: 'login', label: '로그인', state: loginState, detail: loginState === 'ok' ? '반복 실패 없음' : `${loginWorst.username} 1시간에 ${n(loginWorst.hour)}번 실패`, source: '🧪 ops_login_failures', link: 'data:ops_login_failures?days=1' },
    { key: 'bot', label: '봇 AI', state: botState, detail: !aiEnabled() ? 'AI 꺼짐 (이 서버는 BOT_PROVIDER 없음)' : aiPct != null ? `오늘 사용량 ${aiPct}%` : `${provider()} 사용 중`, source: '✅ 봇 설정 · AI 사용량' },
    { key: 'cron', label: '예약 실행', state: jobState, detail: jobsStale ? '3시간 넘게 실행 기록 없음' : `마지막 ${hm(lastJobAt)} · ${jobState === 'ok' ? '모두 성공' : '확인 필요'}`, source: '🧪 ops_job_runs', link: 'data:ops_job_runs' },
    { key: 'storage', label: '저장소', state: storageState, detail: `용량 ${storagePct}% · 오늘 쓰기 ${writesPct}%`, source: '✅ 데이터 탭 현황과 같은 값', link: 'data' },
  ];

  // ── 경고 (급한 순서) ──
  const alerts = [];
  if (rtState !== 'ok') alerts.push({ key: 'rt', level: rtState, area: '채팅', title: '실시간 연결 끊김이 늘었어요', detail: `최근 10분 동안 ${n(counts.rtNow)}번 끊김 (평소 ${rtBase}번 안팎)`, link: 'data:ops_realtime_events?mins=10' });
  for (const b of loginBursts.filter((x) => n(x.hour) >= 3)) {
    alerts.push({ key: `login:${b.username}`, level: n(b.hour) >= 5 ? 'critical' : 'warn', area: '로그인', title: '같은 계정 로그인 실패가 반복돼요', detail: `${b.username} · 1시간에 ${n(b.hour)}번 실패 · IP ${n(b.ips)}곳`, at: hm(b.at), link: `data:ops_login_failures:${b.username}?days=1||org:${b.username}` });
  }
  if (n(counts.errToday) > 0) alerts.push({ key: 'err', level: n(counts.errToday) >= 10 ? 'critical' : 'warn', area: '오류', title: '서버 오류(500)가 생겼어요', detail: `오늘 ${n(counts.errToday)}번${errPaths[0] ? ` · 가장 많은 곳 ${errPaths[0].path}` : ''}`, at: hm(errPaths[0]?.at), link: 'data:ops_errors?days=0' });
  if (stuck.length) alerts.push({ key: 'appr', level: stuck[0].days >= 7 ? 'critical' : 'warn', area: '결재', title: '3일 넘게 멈춘 결재가 있어요', detail: `${stuck.length}건 · 가장 오래된 건 ${stuck[0].days}일째`, link: 'approval' });
  if (botFailed.length) alerts.push({ key: 'bot', level: 'warn', area: '봇', title: '봇이 읽지 못한 파일이 있어요', detail: `${botFailed.length}개 · 봇 답변에 쓰이지 않아요`, link: 'data:bot_index?f=status:error|unsupported||logs:drive' });
  if (n(counts.flagsNew)) alerts.push({ key: 'flags', level: 'warn', area: '채팅', title: '확인할 채팅 신고 · 금칙어가 있어요', detail: `${n(counts.flagsNew)}건`, link: 'data:ops_chat_flags?f=state:new' });
  if (n(counts.reportsOpen)) alerts.push({ key: 'reports', level: 'warn', area: '신고', title: '처리 안 된 오류 신고가 있어요', detail: `${n(counts.reportsOpen)}건 (오늘 ${n(counts.reportsToday)}건)`, link: 'data:ops_reports' });
  if (n(counts.resetsOpen)) alerts.push({ key: 'resets', level: 'warn', area: '계정', title: '비밀번호 찾기 요청이 있어요', detail: `${n(counts.resetsOpen)}건 · 임시 비밀번호를 만들어 주세요`, link: 'accounts' });
  if (storageState !== 'ok') alerts.push({ key: 'storage', level: storageState, area: '저장소', title: '저장소 한도에 가까워요', detail: `용량 ${storagePct}% · 오늘 쓰기 ${writesPct}%`, link: 'data' });
  if (jobState !== 'ok') alerts.push({ key: 'cron', level: jobState, area: '예약', title: jobsStale ? '예약 실행이 멈춘 것 같아요' : '예약 실행에 확인할 결과가 있어요', detail: jobs.filter((j) => j.state !== 'ok').map((j) => `${JOB_LABEL[j.job] ?? j.job}: ${j.detail}`).join(' · ') || '3시간 넘게 기록 없음', link: 'data:ops_job_runs' });
  const rank = { critical: 0, warn: 1, ok: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  // ── 지표 ──
  const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : a ? '새로 생김' : '0');
  const kpis = [
    { key: 'msg', label: '오늘 메시지', value: n(counts.msgToday), unit: '건', delta: `어제보다 ${pct(n(counts.msgToday), n(counts.msgYesterday))}`, source: '✅ messages', link: 'data:messages?days=0' },
    { key: 'online', label: '지금 접속 중', value: live ? live.users : '-', unit: '명', delta: `전체 ${n(counts.people)}명 중`, source: '✅ 실시간 서버', link: 'org' },
    { key: 'rooms', label: '대화가 있었던 방', value: n(counts.roomsToday), unit: '곳', delta: `어제 ${n(counts.roomsYesterday)}곳`, source: '✅ messages · rooms', link: 'data:rooms' },
    { key: 'bot', label: '봇 호출', value: n(counts.botCalls), unit: '번', delta: '봇 방 + "@봇"', source: '✅ messages' },
    { key: 'appr', label: '결재 진행 중', value: n(counts.apprPending), unit: '건', delta: `3일 넘음 ${stuck.length}건`, source: '✅ approval_docs', link: 'approval' },
    { key: 'docs', label: '공문 처리 중', value: n(counts.docsOpen), unit: '건', delta: `기한 3일 안 ${n(counts.docsDue)}건`, source: '✅ official_docs', link: 'data:official_docs||logs:work' },
    { key: 'reports', label: '오류 신고 (미처리)', value: n(counts.reportsOpen), unit: '건', delta: `오늘 접수 ${n(counts.reportsToday)}건`, source: '🧪 ops_reports', link: 'data:ops_reports' },
    { key: 'err', label: '서버 오류 (오늘)', value: n(counts.errToday), unit: '번', delta: `어제 ${n(counts.errYesterday)}번`, source: '🧪 ops_errors', link: 'data:ops_errors?days=0' },
  ];

  // 최근 7일 (메시지가 없는 날도 0 으로)
  const byDay = Object.fromEntries(weekRows.map((r) => [r.day, n(r.n)]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = kstDay(6 - i);
    return { date: day, day: `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`, dow: DOW[new Date(`${day}T00:00:00Z`).getUTCDay()], count: byDay[day] ?? 0, today: i === 6 };
  });

  // 보안 · 로그인 기록 (최근 것부터 섞어서)
  const security = [
    ...loginBursts.map((b) => ({ at: b.at, level: n(b.hour) >= 5 ? 'critical' : n(b.n) >= 3 ? 'warn' : 'ok', event: `로그인 실패 ${n(b.n)}번 (하루)`, who: b.username, detail: `IP ${n(b.ips)}곳`, link: `org:${b.username}` })),
    ...resets.map((r) => ({ at: r.at, level: 'warn', event: '비밀번호 찾기 요청 (처리 전)', who: `${r.nickname} (${r.username})`, detail: '', link: 'accounts' })),
    ...tempPw.map((t) => ({ at: t.at, level: 'ok', event: '임시 비밀번호 발급', who: t.who, detail: `대상 ${t.target}`, link: `logs:admin:${t.target ?? ''}` })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);

  const botCount = Object.fromEntries(botStatus.map((r) => [r.status, n(r.n)]));
  return {
    at: kstStamp(0),
    alerts,
    services,
    kpis,
    week,
    topRooms: topRooms.map((r) => ({ id: r.id, name: r.name, kind: TYPE_LABEL[r.type] ?? r.type, count: n(r.n) })),
    chatFlags: flags.map((f) => ({ ...f, at: shortAt(f.at), kind: f.kind === 'profanity' ? '금칙어' : '신고' })),
    chatFlagsOpen: n(counts.flagsNew), // 확인 중인 전체 수 (목록은 최근 6개만)
    approvalsStuck: stuck.map((s) => ({ id: s.id, docNo: s.doc_no, title: s.title, drafter: s.drafter_name, waitingOn: s.waiting_name ? `${s.waiting_name} (${s.step}차)` : `${s.step}차`, days: n(s.days) })),
    bot: {
      ok: botCount.ok ?? 0,
      empty: botCount.empty ?? 0,
      failed: (botCount.error ?? 0) + (botCount.unsupported ?? 0),
      notIndexed: n(counts.botNotIndexed),
      lastIndexAt: counts.botLastIndexed ? shortAt(counts.botLastIndexed) : null,
      failedFiles: botFailed.map((f) => ({ ...f, reason: f.status === 'unsupported' ? '읽을 수 없는 형식' : '읽다가 오류', at: shortAt(f.at) })),
    },
    jobs: jobs.map((j) => ({ job: j.job, name: JOB_LABEL[j.job] ?? j.job, state: j.state, detail: typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail), at: shortAt(j.at) })),
    security: security.map((s) => ({ ...s, at: shortAt(s.at) })),
    pwOld: n(counts.pwOld),
    reports: reports.map((r) => ({ ...r, at: shortAt(r.at) })),
    errors: errPaths.map((e) => ({ method: e.method, path: e.path, count: n(e.n), at: hm(e.at) })),
    storage: { bytes: n(counts.fileBytes), maxBytes, pct: storagePct, writesToday: n(counts.writesToday), maxWritesPerDay, writesPct },
  };
}

// 'YYYY-MM-DD HH:MM:SS' (한국 시각) — DB 에 저장된 모양과 같게
function kstStamp(offsetMs) {
  return new Date(Date.now() + 9 * 3600e3 + offsetMs).toISOString().slice(0, 19).replace('T', ' ');
}
const hm = (at) => (at ? String(at).slice(11, 16) : '');
// 오늘이면 '10:42', 어제면 '어제 10:42', 그 전이면 '12/14 10:42'
function shortAt(at) {
  if (!at) return '';
  const s = String(at);
  const day = s.slice(0, 10);
  if (day === kstDay(0)) return s.slice(11, 16);
  if (day === kstDay(1)) return `어제 ${s.slice(11, 16)}`;
  return `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} ${s.slice(11, 16)}`;
}
