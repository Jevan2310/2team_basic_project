import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { runWith, getStore, getEnv } from './env.js';
import { serveAvatar } from './modules/users/users.service.js';
import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/users.routes.js';
import departmentRoutes from './modules/departments/departments.routes.js';
import roomRoutes from './modules/rooms/rooms.routes.js';
import driveRoutes from './modules/drive/drive.routes.js';
import calendarRoutes from './modules/calendar/calendar.routes.js';
import noticeRoutes from './modules/notices/notices.routes.js';
import googleRoutes from './modules/google/google.routes.js';
import botRoutes from './modules/bot/bot.routes.js';
import approvalRoutes from './modules/approval/approval.routes.js';
import adminRoutes from './modules/admin/admin.routes.js'; // 계정 관리 (관리자) — 비밀번호 찾기 요청·임시 비밀번호
import meetingRoutes from './modules/meetings/meetings.routes.js';
import reportRoutes from './modules/reports/reports.routes.js';
import documentRoutes from './modules/documents/documents.routes.js';
import securityRoutes from './modules/security/security.routes.js'; // 설정 › 보안 (OTP 등, 2026-12-18)
import opsReportRoutes from './modules/opsReports/opsReports.routes.js'; // 설정 › 문제 신고 (2026-12-18)

// 회사 하나의 API (멀티 테넌시, 2026-12-18)
// 예전에는 Worker 입구(index.js)였는데, 이제는 회사 객체(tenant/cell.js) 안에서 돈다.
// index.js 가 요청을 그 회사 객체로 보내고, 객체가 env.DB = 그 회사 DB, env.FILES = 그 회사 폴더로 이 앱을 부른다
// → 기능 코드(modules/*)는 회사를 몰라도 됨. 회사 이름이 필요하면 getCompany() (env.js)
const app = new Hono();

// 요청마다 env·ctx 를 서비스 코드가 꺼내 쓸 수 있게 (env.js)
// realtime: 봇 도구가 실시간 객체(Durable Object) 안에서 API 를 부를 때(bot/internal.js) 그 객체를 이어받아 알림을 바로 보냄.
//           보통 요청에서는 비어 있어서 지금과 같음
//          company(지금 회사)도 바깥(회사 객체)에서 이어받음
app.use('*', (c, next) => runWith({ ...getStore(), env: c.env, ctx: c.executionCtx }, next));

// 기능(모듈)마다 주소 앞부분을 하나씩 (Express 판 app.js 와 같은 주소)
app.route('/api/health', healthRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/users', userRoutes);
app.route('/api/departments', departmentRoutes);
app.route('/api/rooms', roomRoutes);
app.route('/api/drive', driveRoutes);
app.route('/api/calendar', calendarRoutes);
app.route('/api/notices', noticeRoutes);
app.route('/api/google', googleRoutes);
app.route('/api/bot', botRoutes);
app.route('/api/approvals', approvalRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/meetings', meetingRoutes);
app.route('/api/reports', reportRoutes);
app.route('/api/documents', documentRoutes);
app.route('/api/security', securityRoutes);
app.route('/api/ops-reports', opsReportRoutes);

// 올린 사진 (프로필)
app.get('/uploads/avatars/:name', async (c) => (await serveAvatar(c.req.param('name'))) ?? c.notFound());

// 개발용: 시험 데이터 넣기 (scripts/seed-*.mjs). 예전의 wrangler d1 execute 자리 — 회사 DB 가 D1 이 아니라서
// npm run dev 가 DEV_SQL=1 을 켤 때만, 내 컴퓨터 주소에서만 된다. 배포에는 DEV_SQL 이 없어서 없는 주소처럼 404
app.post('/api/_dev/sql', async (c) => {
  const host = new URL(c.req.url).hostname;
  if (getEnv().DEV_SQL !== '1' || !['localhost', '127.0.0.1'].includes(host) || !getEnv().DEV_EXEC) return c.json({ message: '없는 API 주소예요.' }, 404);
  const { sql } = await c.req.json().catch(() => ({}));
  if (typeof sql !== 'string' || !sql.trim()) return c.json({ message: 'sql 이 비었어요.' }, 400);
  return c.json({ ok: true, rows: getEnv().DEV_EXEC(sql) });
});

// 없는 API 주소
app.all('/api/*', (c) => c.json({ message: '없는 API 주소예요.' }, 404));

// 처리 못 한 오류: 상태 코드가 붙은 오류(400·403·404 …, 구글 연동 502·503, R2 상한 507 등)는 그 코드와 문구로, 나머지만 500
// (구글 오류는 화면이 구분할 수 있게 code 도 같이: google_reconnect 등)
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  const status = Number(err.status);
  if ((status >= 400 && status < 500) || ([502, 503, 507].includes(status) && err.message)) {
    return c.json({ message: err.expose === false ? '잘못된 요청이에요.' : err.message, ...(err.code ? { code: err.code } : {}) }, status);
  }
  console.error(err);
  return c.json({ message: '서버 오류가 났어요.' }, 500);
});

export default app;
