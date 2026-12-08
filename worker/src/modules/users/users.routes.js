import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { pool } from '../../lib/db.js';
import { checkProfile, isUnknownDepartment, UNKNOWN_DEPARTMENT } from './users.rules.js';
import { AVATAR_MAX_BYTES, AVATAR_TYPES, detectImageType, updateProfile, saveAvatar, clearAvatar } from './users.service.js';

const router = new Hono();
router.use(requireAuth);

// 프로필이 바뀌면 접속한 모두에게 → 다른 사람 화면의 이름·사진도 바로 바뀜
const announce = (user) => getIo().emit('user:updated', publicProfile(user));

// GET /api/users → { users: [{ id, nickname, department, role, position, avatarUrl }] }
router.get('/', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, nickname, department, role, position, avatar_url AS avatarUrl FROM users WHERE role <> 'bot' ORDER BY department IS NULL, department, nickname",
  );
  return c.json({ users: rows.map(publicProfile) });
});

// GET /api/users/:userId → { user: { id, nickname, department, role, avatarUrl, officePhone, workEmail } }
// 프로필 카드(사진·이름을 누르면 뜨는 작은 창)용. 로그인한 사람이면 누구나 볼 수 있다.
// 공개 칸(publicProfile)에 더해 사내 전화번호(내선)·회사 메일을 보여 준다 — 같은 회사 사람이 연락할 때 쓰는 업무 연락처라서.
// 로그인 아이디·구글 메일·핸드폰은 지금처럼 본인에게만 (0005_user_contact.sql 설명). 봇·없는 사람은 404
router.get('/:userId{[0-9]+}', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, nickname, department, role, avatar_url AS avatarUrl, office_phone AS officePhone, work_email AS workEmail FROM users WHERE id = ? AND role <> 'bot'",
    [Number(c.req.param('userId'))],
  );
  if (!rows[0]) return c.json({ message: '없는 사용자예요.' }, 404);
  return c.json({ user: { ...publicProfile(rows[0]), officePhone: rows[0].officePhone ?? null, workEmail: rows[0].workEmail ?? null } });
});

// PATCH /api/users/me  { nickname?, department?, workEmail?, googleEmail?, officePhone?, mobilePhone? } → { user }
// 연락처는 본인 user 에만 (사람 목록·user:updated 에는 없음). 회사 메일·사내 전화번호는 비울 수 없음, 구글 메일·핸드폰은 빈 글자면 지움
router.patch('/me', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const error = checkProfile(b ?? {}, { partial: true });
  if (error) return c.json({ message: error }, 400);
  try {
    const user = await updateProfile(c.get('user').id, b);
    announce(user);
    return c.json({ user });
  } catch (err) {
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    throw err;
  }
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
