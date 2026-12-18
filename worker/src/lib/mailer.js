import { getEnv } from '../env.js';

// 메일 보내기 (2026-12-18) — 무료: 시연용 Gmail 계정 + 앱 비밀번호로 Gmail SMTP(465, TLS)
//   GMAIL_USER · GMAIL_APP_PASSWORD 가 없으면 "시연 모드": 실제로 보내지 않고 { demo: true } 만 돌려준다
//   (부르는 쪽이 화면에 코드를 보여 줄지 정함). 앱 비밀번호는 로컬 .dev.vars / 배포는 wrangler secret put
//   Workers 는 25번 포트만 막혀 있고 465 는 됨. worker-mailer 는 cloudflare:sockets 를 쓰므로 보낼 때만 불러온다 (테스트 · 시연 모드에서는 안 불림)

export function mailConfigured() {
  const e = getEnv();
  return Boolean(e.GMAIL_USER && e.GMAIL_APP_PASSWORD);
}

export async function sendMail({ to, subject, text, html }) {
  if (!mailConfigured()) return { demo: true };
  const e = getEnv();
  const { WorkerMailer } = await import('worker-mailer');
  await WorkerMailer.send(
    {
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      startTls: false,
      authType: 'plain',
      credentials: { username: e.GMAIL_USER, password: String(e.GMAIL_APP_PASSWORD).replace(/\s/g, '') },
      socketTimeoutMs: 15000,
      responseTimeoutMs: 15000,
    },
    { from: { name: e.MAIL_FROM_NAME || 'TAVO', email: e.GMAIL_USER }, to, subject, text, html },
  );
  return { demo: false };
}
