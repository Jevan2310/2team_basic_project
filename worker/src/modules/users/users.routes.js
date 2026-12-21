import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { pool } from '../../lib/db.js';
import { checkProfile, cleanContact, isUnknownDepartment, UNKNOWN_DEPARTMENT } from './users.rules.js';
import { changePassword, checkCurrentPassword, emailTakenMessage, emailDuplicateMessage, WRONG_CURRENT_PASSWORD } from '../auth/recovery.service.js';
import { createLimiter, tooMany } from '../../lib/rateLimit.js';
import { markPasswordChanged, passwordStatus } from '../auth/passwordAge.service.js';
import { passwordError } from '../../../../shared/passwordPolicy.js';
import { botNameError, cleanBotName } from '../../../../shared/botName.js';

// 비밀번호 바꾸기에서 지금 비밀번호를 틀린 횟수: 한 사람당 15분에 5번까지 (로그인해 둔 남의 화면에서 하나씩 넣어 보는 것 막기).
// 확인(1단계)과 바꾸기(2단계)가 같이 센다. 맞히면 초기화
export const wrongCurrentPw = createLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
import { AVATAR_MAX_BYTES, AVATAR_TYPES, detectImageType, updateProfile, saveAvatar, clearAvatar } from './users.service.js';

const router = new Hono();
router.use(requireAuth);

// 프로필이 바뀌면 접속한 모두에게 → 다른 사람 화면의 이름·사진도 바로 바뀜
const announce = (user) => getIo().emit('user:updated', publicProfile(user));

// GET /api/users → { users: [{ id, nickname, department, role, position, avatarUrl, officePhone, workEmail }] }
// 조직도 표에 쓰려고 사내 전화번호(내선) · 회사 메일도 같이 준다 (아래 /:userId 와 같은 기준 — 같은 회사 사람이 연락할 때 쓰는 업무 연락처)
router.get('/', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, nickname, department, role, position, title, avatar_url AS avatarUrl, office_phone AS officePhone, work_email AS workEmail FROM users WHERE role <> 'bot' ORDER BY department IS NULL, department, nickname",
  );
  return c.json({ users: rows.map((r) => ({ ...publicProfile(r), officePhone: r.officePhone ?? null, workEmail: r.workEmail ?? null })) });
});

// GET /api/users/:userId → { user: { id, nickname, department, role, avatarUrl, officePhone, workEmail } }
// 프로필 카드(사진·이름을 누르면 뜨는 작은 창)용. 로그인한 사람이면 누구나 볼 수 있다.
// 공개 칸(publicProfile)에 더해 사내 전화번호(내선)·회사 메일을 보여 준다 — 같은 회사 사람이 연락할 때 쓰는 업무 연락처라서.
// 로그인 아이디·구글 메일·핸드폰은 지금처럼 본인에게만 (0005_user_contact.sql 설명). 봇·없는 사람은 404
router.get('/:userId{[0-9]+}', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, nickname, department, role, position, title, avatar_url AS avatarUrl, office_phone AS officePhone, work_email AS workEmail FROM users WHERE id = ? AND role <> 'bot'",
    [Number(c.req.param('userId'))],
  );
  if (!rows[0]) return c.json({ message: '없는 사용자예요.' }, 404);
  return c.json({ user: { ...publicProfile(rows[0]), officePhone: rows[0].officePhone ?? null, workEmail: rows[0].workEmail ?? null } });
});

// PATCH /api/users/me  { nickname?, department?, workEmail?, googleEmail?, officePhone?, mobilePhone? } → { user }
// 연락처는 본인 user 에만 (사람 목록·user:updated 에는 없음). 회사 메일·사내 전화번호는 비울 수 없음, 구글 메일·핸드폰은 빈 글자면 지움
router.patch('/me', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  // 부서는 관리자가 조직도에서만 바꾼다 (2026-12-09, PUT /api/admin/users/:id/department).
  // 예전 화면이 지금 부서를 그대로 같이 보내는 건 괜찮게 (그 칸만 빼고 저장), 다른 부서로 바꾸려 하면 막음
  if (b.department !== undefined) {
    if ((b.department || null) !== (c.get('user').department ?? null)) return c.json({ message: '부서는 관리자가 조직도에서 변경해요.' }, 403);
    delete b.department;
  }
  // 회사 메일은 설정 › 보안에서 새 주소로 온 코드를 맞혀야 바뀐다 (2026-12-18, /api/security/email/*).
  // 예전 화면이 지금 메일을 그대로 같이 보내는 건 괜찮게 (그 칸만 빼고 저장), 다른 주소로 바꾸려 하면 막음
  if (b.workEmail !== undefined) {
    const same = String(b.workEmail ?? '').trim().toLowerCase() === String(c.get('user').workEmail ?? '').toLowerCase();
    if (!same) return c.json({ message: '회사 메일은 설정 › 보안에서 인증하고 바꿔요.' }, 403);
    delete b.workEmail;
  }
  const error = checkProfile(b ?? {}, { partial: true });
  if (error) return c.json({ message: error }, 400);
  // 회사 메일·구글 메일은 사람마다 달라야 함 (0011). 바꾸려는 칸만 검사, 내 것끼리는 같아도 됨
  const taken = await emailTakenMessage(cleanContact(b), c.get('user').id);
  if (taken) return c.json({ message: taken }, 409);
  try {
    const user = await updateProfile(c.get('user').id, b);
    announce(user);
    return c.json({ user });
  } catch (err) {
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    const dupEmail = emailDuplicateMessage(err);
    if (dupEmail) return c.json({ message: dupEmail }, 409);
    throw err;
  }
});

// PUT /api/users/me/bot-name { botName } → { user }  AI 비서 이름 (2026-12-21). 나에게만 보이고, 비우면 기본 이름 'TAVO AI'
router.put('/me/bot-name', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  const error = botNameError(b.botName);
  if (error) return c.json({ message: error }, 400);
  const me = c.get('user');
  const botName = cleanBotName(b.botName);
  await pool.query('UPDATE users SET bot_name = ? WHERE id = ?', [botName, me.id]);
  // 실시간 서버가 기억해 둔 내 정보(30초)를 지우게 — 바로 다음 질문부터 새 이름으로 답함. 남에게 보이는 칸은 그대로라 나에게만 보냄
  getIo().to(`user:${me.id}`).emit('user:updated', publicProfile(me));
  return c.json({ user: { ...me, botName } });
});

// POST /api/users/me/password/verify  { currentPassword } → { ok: true } | 400 틀림 | 429 너무 많이 틀림
// 비밀번호 바꾸기 1단계: 지금 비밀번호가 맞아야 화면이 새 비밀번호 칸을 연다 (2026-12-09 포너).
// 화면만 막는 게 아니라 2단계(PUT)에서도 지금 비밀번호를 다시 확인한다
router.post('/me/password/verify', async (c) => {
  const key = String(c.get('user').id);
  const wait = wrongCurrentPw.blockedFor(key);
  if (wait) return tooMany(c, wait, '비밀번호 확인');
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  if (!(await checkCurrentPassword(c.get('user').id, b.currentPassword))) {
    wrongCurrentPw.hit(key);
    return c.json({ message: WRONG_CURRENT_PASSWORD }, 400);
  }
  wrongCurrentPw.reset(key);
  return c.json({ ok: true });
});

// PUT /api/users/me/password  { currentPassword, newPassword } → { user }
// 지금 비밀번호가 맞아야 바뀐다. 임시 비밀번호로 들어온 사람도 여기서 새 비밀번호를 정한다 (mustChangePassword 가 풀림)
// ※ 이미 로그인해 둔 다른 기기의 토큰은 만료(7일)까지 그대로 — 토큰을 끊는 건 다음 단계
router.put('/me/password', async (c) => {
  const key = String(c.get('user').id);
  const wait = wrongCurrentPw.blockedFor(key);
  if (wait) return tooMany(c, wait, '비밀번호 확인');
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  // 새 비밀번호 규칙 (shared/passwordPolicy.js, 2026-12-15) — changePassword(recovery.service.js) 의 예전 검사보다 먼저.
  // 임시 비밀번호로 들어와 새로 정하는 사람도 여기를 지나므로 같은 규칙이 적용된다
  const ruleError = passwordError(b.newPassword, { username: c.get('user').username });
  if (ruleError) return c.json({ message: ruleError }, 400);
  const error = await changePassword(c.get('user').id, b, { keepSid: c.get('sid') }); // 지금 로그인만 남기고 다른 기기는 로그아웃
  if (error === WRONG_CURRENT_PASSWORD) wrongCurrentPw.hit(key);
  if (error) return c.json({ message: error }, 400);
  wrongCurrentPw.reset(key);
  // 90일 알림 기준 시각을 지금으로 (비밀번호는 이미 바뀌었으니 실패해도 응답은 성공 — 알림이 한 번 더 뜰 뿐)
  await markPasswordChanged(c.get('user').id).catch((err) => console.error('비밀번호 변경 시각 저장 실패', err));
  return c.json({ user: { ...c.get('user'), mustChangePassword: false } });
});

// GET /api/users/me/password-status → { changedAt, days, due }
// 마지막 비밀번호 변경(없으면 가입일)부터 며칠 지났는지. due = 90일이 지나 변경 알림을 띄울 때 (강제 아님, 2026-12-15)
router.get('/me/password-status', async (c) => {
  const status = await passwordStatus(c.get('user').id);
  if (!status) return c.json({ message: '사용자를 찾을 수 없어요.' }, 404);
  return c.json(status);
});

// PUT /api/users/me/avatar  본문 = 이미지 그대로 (image/jpeg | png | webp, 2MB 이하) → { user }
router.put('/me/avatar', async (c) => {
  const type = (c.req.header('Content-Type') ?? '').split(';')[0].trim();
  if (!Object.values(AVATAR_TYPES).includes(type)) return c.json({ message: 'JPG·PNG·WEBP 사진만 올릴 수 있어요.' }, 400);
  if (Number(c.req.header('Content-Length') ?? 0) > AVATAR_MAX_BYTES) return c.json({ message: '파일이 너무 커요. 2MB 이하로 올려 주세요.' }, 413);
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (buf.length === 0) return c.json({ message: 'JPG·PNG·WEBP 사진만 올릴 수 있어요.' }, 400);
  if (buf.length > AVATAR_MAX_BYTES) return c.json({ message: '파일이 너무 커요. 2MB 이하로 올려 주세요.' }, 413);
  const ext = detectImageType(buf);
  if (!ext) return c.json({ message: '사진 파일이 아니에요.' }, 400);
  const user = await saveAvatar(c.get('user'), buf, ext);
  announce(user);
  return c.json({ user });
});

// DELETE /api/users/me/avatar → { user }
router.delete('/me/avatar', async (c) => {
  const user = await clearAvatar(c.get('user'));
  announce(user);
  return c.json({ user });
});

export default router;
