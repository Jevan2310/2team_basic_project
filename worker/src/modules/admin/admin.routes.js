import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { pool } from '../../lib/db.js';
import { issueTempPassword, listResetRequests, openResetCount } from '../auth/recovery.service.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { updateProfile } from '../users/users.service.js';
import { checkProfile, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';
import { isAdmin, isOwner, ROLES } from '../../lib/roles.js';

// 관리자 페이지 API (2026-12-09 계정 관리 · 2026-12-11 권한 3단계 — lib/roles.js)
// 비밀번호 찾기 요청 · 임시 비밀번호 · 부서 · 직책: 관리자 이상(admin · owner)
// 권한 바꾸기(관리자 지정 · 해제): 최종 관리자(owner)만
const router = new Hono();
router.use(requireAuth);
router.use(async (c, next) => {
  if (!isAdmin(c.get('user'))) return c.json({ message: '관리자만 할 수 있어요.' }, 403);
  await next();
});

// GET /api/admin/password-resets → { requests: [{ id, userId, createdAt, username, nickname, department, avatarUrl }] }
router.get('/password-resets', async (c) => c.json({ requests: await listResetRequests() }));

// GET /api/admin/password-resets/count → { count } (아이콘 줄 빨간 숫자)
router.get('/password-resets/count', async (c) => c.json({ count: await openResetCount() }));

// GET /api/admin/users → { users: [{ id, username, nickname, department, role, position, avatarUrl, mustChangePassword }] }
// 요청이 없어도 관리자가 직접 임시 비밀번호를 줄 수 있게 전체 목록 (관리자에게는 아이디도 보임 — 누구 계정인지 확인용)
router.get('/users', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, username, nickname, department, role, position, avatar_url AS avatarUrl, must_change_password AS mustChangePassword FROM users WHERE role <> 'bot' ORDER BY department IS NULL, department, nickname",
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
// 부서 변경은 관리자만, 관리자 페이지 '조직' 탭에서 (2026-12-09 조직도 → 2026-12-11 관리자 페이지로. 예전엔 본인이 내 프로필에서 바꿨음).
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

// 사람 한 명 (봇 · 없는 사람이면 null) — 아래 직책 · 권한 바꾸기에서
async function findPerson(userId) {
  const [rows] = await pool.query("SELECT id, role FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  return rows[0] ?? null;
}
const announce = async (userId) => {
  const [rows] = await pool.query('SELECT id, nickname, department, role, position, avatar_url AS avatarUrl FROM users WHERE id = ?', [userId]);
  const user = publicProfile(rows[0]);
  getIo().emit('user:updated', user); // 조직도 · 프로필 카드 · 그 사람 화면(메뉴에 관리자 페이지 보이기 등)이 바로 바뀜
  return user;
};

// PUT /api/admin/users/:userId/position  { position: '사원' | '팀장' | null } → { user }
// 직책은 결재선 자동 채움 · 전결 · 주간보고 확인(팀장)에 쓰임. 비우면 사원처럼
const POSITIONS = ['사원', '팀장'];
router.put('/users/:userId{[0-9]+}/position', async (c) => {
  const userId = Number(c.req.param('userId'));
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  const position = b.position || null;
  if (position !== null && !POSITIONS.includes(position)) return c.json({ message: '직책은 사원 · 팀장 중에서 골라 주세요.' }, 400);
  if (!(await findPerson(userId))) return c.json({ message: '없는 사용자예요.' }, 404);
  await pool.query('UPDATE users SET position = ? WHERE id = ?', [position, userId]);
  return c.json({ user: await announce(userId) });
});

// PUT /api/admin/users/:userId/role  { role: 'user' | 'admin' | 'owner' } → { user }
// 최종 관리자만. 최종 관리자가 한 명도 안 남게는 못 바꿈 (마지막 최종 관리자는 내려갈 수 없음)
router.put('/users/:userId{[0-9]+}/role', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ message: '관리자 지정 · 해제는 최종 관리자만 할 수 있어요.' }, 403);
  const userId = Number(c.req.param('userId'));
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  if (!ROLES.includes(b.role)) return c.json({ message: '권한은 일반 · 관리자 · 최종 관리자 중에서 골라 주세요.' }, 400);
  const person = await findPerson(userId);
  if (!person) return c.json({ message: '없는 사용자예요.' }, 404);
  if (person.role === b.role) return c.json({ user: await announce(userId) });
  if (person.role === 'owner') {
    // 내려가는 사람 말고 다른 최종 관리자가 있을 때만 (동시에 두 명이 서로 내리는 경우도 SQL 한 줄로 막음)
    const [res] = await pool.query("UPDATE users SET role = ? WHERE id = ? AND role = 'owner' AND (SELECT COUNT(*) FROM users WHERE role = 'owner') > 1", [b.role, userId]);
    if (!res.affectedRows) return c.json({ message: '최종 관리자가 한 명은 있어야 해요. 다른 사람을 먼저 최종 관리자로 지정해 주세요.' }, 409);
  } else {
    await pool.query('UPDATE users SET role = ? WHERE id = ?', [b.role, userId]);
  }
  return c.json({ user: await announce(userId) });
});

export default router;
