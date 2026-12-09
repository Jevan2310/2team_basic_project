import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { pool } from '../../lib/db.js';
import { issueTempPassword, listResetRequests, openResetCount } from '../auth/recovery.service.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { updateProfile } from '../users/users.service.js';
import { checkProfile, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';

// 관리자 전용: 계정 관리 (2026-12-09 포너 — 비밀번호 찾기 A안)
// 비밀번호 찾기 요청 보기 · 임시 비밀번호 발급. role = 'admin' 만 (아니면 403)
const router = new Hono();
router.use(requireAuth);
router.use(async (c, next) => {
  if (c.get('user').role !== 'admin') return c.json({ message: '관리자만 할 수 있어요.' }, 403);
  await next();
});

// GET /api/admin/password-resets → { requests: [{ id, userId, createdAt, username, nickname, department, avatarUrl }] }
router.get('/password-resets', async (c) => c.json({ requests: await listResetRequests() }));

// GET /api/admin/password-resets/count → { count } (아이콘 줄 빨간 숫자)
router.get('/password-resets/count', async (c) => c.json({ count: await openResetCount() }));

// GET /api/admin/users → { users: [{ id, username, nickname, department, role, avatarUrl, mustChangePassword }] }
// 요청이 없어도 관리자가 직접 임시 비밀번호를 줄 수 있게 전체 목록 (관리자에게는 아이디도 보임 — 누구 계정인지 확인용)
router.get('/users', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, username, nickname, department, role, avatar_url AS avatarUrl, must_change_password AS mustChangePassword FROM users WHERE role <> 'bot' ORDER BY department IS NULL, department, nickname",
  );
  return c.json({ users: rows.map((u) => ({ ...u, mustChangePassword: Boolean(u.mustChangePassword) })) });
});

// POST /api/admin/users/:userId/temp-password → { tempPassword }
// 임시 비밀번호는 이 응답에서 한 번만 보인다 (DB 에는 해시만). 그 사람은 다음 로그인 때 새 비밀번호를 정해야 함
router.post('/users/:userId{[0-9]+}/temp-password', async (c) => {
  const userId = Number(c.req.param('userId'));
  // 나 자신에게는 발급 안 됨 (2026-12-09): 발급하는 순간 내 계정이 "새 비밀번호부터" 상태가 돼서
  // 이 화면의 다음 요청부터 전부 403 이 됨 → 내 비밀번호는 내 프로필 → 비밀번호 변경에서
  if (userId === c.get('user').id) return c.json({ message: '내 비밀번호는 내 프로필에서 변경해요.' }, 400);
  const temp = await issueTempPassword(userId, c.get('user').id);
  if (!temp) return c.json({ message: '없는 사용자예요.' }, 404);
  return c.json({ tempPassword: temp });
});

// PUT /api/admin/users/:userId/department  { department: '개발팀' | null } → { user }
// 부서 변경은 관리자만, 조직도에서 (2026-12-09 포너 — 예전엔 본인이 내 프로필에서 바꿨음).
// 바뀌면 모두에게 user:updated → 조직도·채팅 이름 옆 부서가 바로 바뀌고,
// 그 사람 화면은 방 목록을 다시 받으면서 부서방도 새 부서로 옮겨진다 (rooms.routes syncDepartmentRoom)
router.put('/users/:userId{[0-9]+}/department', async (c) => {
  const userId = Number(c.req.param('userId'));
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  if (b.department === undefined) return c.json({ message: '부서를 골라 주세요.' }, 400);
  const department = b.department || null; // 빈 글자 = 부서 없음
  const error = checkProfile({ department }, { partial: true });
  if (error) return c.json({ message: error }, 400);
  const [rows] = await pool.query("SELECT id FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  if (!rows[0]) return c.json({ message: '없는 사용자예요.' }, 404);
  try {
    const user = await updateProfile(userId, { department });
    getIo().emit('user:updated', publicProfile(user));
    return c.json({ user: publicProfile(user) });
  } catch (err) {
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    throw err;
  }
});

export default router;
