import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { runWith, getStore } from './env.js';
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
import { REALTIME_NAME } from './realtime/io.js';
import { pullGoogleChanges } from './modules/drive/googleFiles.js';
import { autoSubmitDue } from './modules/reports/reports.service.js';
import { expireDue } from './modules/google/google.expiry.js';
import { remindDue } from './modules/documents/documents.service.js';
import { autoCleanupOps } from './modules/admin/admin.data.js';
export { Realtime } from './realtime/Realtime.js';

// TeamTalk Worker 입구: /api/* 는 Hono 라우터, /ws 는 실시간(Durable Object), /uploads/* 는 R2 의 사진, 나머지는 화면(정적 파일)
const app = new Hono();

// 요청마다 env·ctx 를 서비스 코드가 꺼내 쓸 수 있게 (env.js)
// realtime: 봇 도구가 실시간 객체(Durable Object) 안에서 API 를 부를 때(bot/internal.js) 그 객체를 이어받아 알림을 바로 보냄.
//           보통 요청에서는 비어 있어서 지금과 같음
app.use('*', (c, next) => runWith({ env: c.env, ctx: c.executionCtx, realtime: getStore()?.realtime }, next));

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

// 실시간: WebSocket 연결은 Durable Object 로 그대로 넘긴다 (로그인 확인은 Durable Object 안에서)
app.get('/ws', (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ message: 'WebSocket 으로 연결해 주세요.' }, 426);
  const stub = c.env.REALTIME.get(c.env.REALTIME.idFromName(REALTIME_NAME));
  return stub.fetch(c.req.raw);
});

// 올린 사진 (프로필)
app.get('/uploads/avatars/:name', async (c) => (await serveAvatar(c.req.param('name'))) ?? c.notFound());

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

// 예약 실행 (wrangler.jsonc triggers.crons, 2시간마다): 구글에서 지우거나 되살린 구글 문서를 TeamTalk 드라이브에 맞춤 + 주간보고 마감 자동 제출 + 공문 회신 기한 알림 + 유지기간이 지난 구글 연결 끊기 + 오래된 운영 기록 정리
export default {
  fetch: app.fetch,
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runWith({ env, ctx }, async () => {
        // 일마다 따로 잡음 — 하나가 실패해도 나머지는 돌게
        const result = await pullGoogleChanges().catch((err) => (console.error('[google pull]', err), null));
        if (result && (result.trashed || result.restored || result.skipped)) console.log('[google pull]', JSON.stringify(result));
        // 주간보고: 마감(금 18:00)이 지난 임시 저장을 자동 제출
        const auto = await autoSubmitDue().catch((err) => console.error('[report auto]', err));
        if (auto) console.log('[report auto]', auto);
        // 공문: 회신 기한 하루 전 · 당일 알림
        const due = await remindDue().catch((err) => console.error('[document due]', err));
        if (due) console.log('[document due]', due);
        // 구글 연결: 관리자가 정한 유지기간이 지났으면 끊고 본인에게 알림
        const expired = await expireDue().catch((err) => console.error('[google expiry]', err));
        if (expired) console.log('[google expiry]', expired);
        // 운영 기록(ops_*): 오래된 것 자동 정리 (관리자 페이지 데이터 탭의 '정리' 버튼 대신)
        const ops = await autoCleanupOps().catch((err) => console.error('[ops cleanup]', err));
        if (ops) console.log('[ops cleanup]', ops);
      }),
    );
  },
};
