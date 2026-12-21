import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { pool, batch } from '../../lib/db.js';
import { issueTempPassword, listResetRequests, openResetCount } from '../auth/recovery.service.js';
import { getIo } from '../../realtime/io.js';
import { publicProfile } from '../auth/auth.service.js';
import { updateProfile } from '../users/users.service.js';
import { checkProfile, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';
import { isAdmin, isOwner, ROLES } from '../../lib/roles.js';
import { audit, personLabel } from '../../lib/audit.js';
import { dataOverview, tableRows, tableRow, cleanupList, runCleanup, searchAll } from './admin.data.js';
import { getLinkDays, setLinkDays, parseLinkDays, expiryPreview, expireDue, MAX_LINK_DAYS } from '../google/google.expiry.js';
import { listLogs, LOG_KINDS } from './admin.logs.js';
import { opsSummary } from './admin.ops.js';
import { reviewFlag, REVIEW_RESULTS, REVIEW_NOTE_MAX } from '../messages/reports.service.js';
import { listWords, addWord, removeWord } from '../messages/profanity.js';
import { handleReport, HANDLE_STATES } from '../opsReports/opsReports.service.js';
import { listSessions, personSessions } from './admin.sessions.js';
import { endAllSessions } from '../auth/session.service.js';
import { listTrust, revokeTrust, revokeAllTrust } from '../auth/trust.service.js';
import { isSecurityRequired, setSecurityRequired, gatePreview } from '../security/securityGate.js';
import { rpFromRequest } from '../security/passkey.service.js';
import { listSignupRequests, pendingCount, approveSignupRequest, rejectSignupRequest, SignupRequestError } from '../auth/signupRequest.service.js';

// 관리자 페이지 API (2026-12-09 계정 관리 · 2026-12-11 권한 3단계 — lib/roles.js)
// 비밀번호 찾기 요청 · 임시 비밀번호 · 부서 · 직책: 관리자 이상(admin · owner)
// 권한 바꾸기(관리자 지정 · 해제) · 데이터 탭: 최종 관리자(owner)만
// 바꾸는 작업은 모두 관리자 작업 기록(admin_audit)에 남김 → '로그' 탭
const router = new Hono();
const ROLE_KO = { user: '일반', admin: '관리자', owner: '최종 관리자' }; // 기록 글용
router.use(requireAuth);
router.use(async (c, next) => {
  if (!isAdmin(c.get('user'))) return c.json({ message: '관리자만 할 수 있어요.' }, 403);
  await next();
});

// GET /api/admin/password-resets → { requests: [{ id, userId, createdAt, username, nickname, department, avatarUrl }] }
router.get('/password-resets', async (c) => c.json({ requests: await listResetRequests() }));

// GET /api/admin/password-resets/count → { count } (아이콘 줄 빨간 숫자)
router.get('/password-resets/count', async (c) => c.json({ count: await openResetCount() }));

// ── 가입 요청 (2026-12-18 포너) — 관리자 › 사용자 탭 위쪽 '가입 요청' (signupRequest.service.js) ──
// 보기는 관리자 이상(누가 기다리는지 알고 최종 관리자에게 말해 줄 수 있게), 승인 · 거절은 최종 관리자만.
// 가입 = 회사 안으로 들이는 일이라 권한 중 무게가 커서 (관리자 계정 하나가 털려도 외부 사람을 마음대로 들이지 못하게)

// GET /api/admin/signup-requests → { requests: [{ id, username, nickname, workEmail, googleEmail, officePhone, mobilePhone, ip, device, createdAt }], canDecide }
router.get('/signup-requests', async (c) => c.json({ requests: await listSignupRequests(), canDecide: isOwner(c.get('user')) }));

// GET /api/admin/signup-requests/count → { count } (관리자 페이지 '사용자' 탭 · 아이콘 줄 빨간 숫자)
router.get('/signup-requests/count', async (c) => c.json({ count: await pendingCount() }));

const OWNER_ONLY_SIGNUP = '가입 승인 · 거절은 최종 관리자만 할 수 있어요.';
const signupLabel = (r) => `${r.nickname} (@${r.username})`;
const signupFail = (c, err) => {
  if (err instanceof SignupRequestError) return c.json({ message: err.message, code: err.code }, err.status);
  throw err;
};

// POST /api/admin/signup-requests/:id/approve → { user } — 계정이 생기고 부서 없음 → '신규 입사자 안내' 방으로
router.post('/signup-requests/:id{[0-9]+}/approve', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ message: OWNER_ONLY_SIGNUP }, 403);
  try {
    const { user, request } = await approveSignupRequest(Number(c.req.param('id')));
    await audit(c.get('user'), 'signup_approve', signupLabel(request), `요청 ${request.created_at}`);
    return c.json({ user });
  } catch (err) {
    return signupFail(c, err);
  }
});

// POST /api/admin/signup-requests/:id/reject → { ok } — 요청만 지움 (계정은 생기지 않음, 같은 아이디로 다시 가입 요청 가능)
router.post('/signup-requests/:id{[0-9]+}/reject', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ message: OWNER_ONLY_SIGNUP }, 403);
  try {
    const request = await rejectSignupRequest(Number(c.req.param('id')));
    await audit(c.get('user'), 'signup_reject', signupLabel(request), `요청 ${request.created_at}`);
    return c.json({ ok: true });
  } catch (err) {
    return signupFail(c, err);
  }
});

// GET /api/admin/users → { users: [{ id, username, nickname, department, role, position, avatarUrl, mustChangePassword }] }
// 요청이 없어도 관리자가 직접 임시 비밀번호를 줄 수 있게 전체 목록 (관리자에게는 아이디도 보임 — 누구 계정인지 확인용)
router.get('/users', async (c) => {
  const [rows] = await pool.query(
    "SELECT id, username, nickname, department, role, position, title, avatar_url AS avatarUrl, must_change_password AS mustChangePassword FROM users WHERE role <> 'bot' ORDER BY department IS NULL, department, nickname",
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
  // 관리자 · 최종 관리자의 임시 비밀번호는 최종 관리자만 (관리자가 최종 관리자 계정을 가로채지 못하게)
  const [[target]] = await pool.query('SELECT role FROM users WHERE id = ?', [userId]);
  if (isAdmin(target) && !isOwner(c.get('user'))) return c.json({ message: '관리자 계정의 임시 비밀번호는 최종 관리자만 만들 수 있어요.' }, 403);
  const temp = await issueTempPassword(userId, c.get('user').id);
  if (!temp) return c.json({ message: '없는 사용자예요.' }, 404);
  await audit(c.get('user'), 'temp_password', await personLabel(userId));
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
  const [rows] = await pool.query("SELECT id, department FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  if (!rows[0]) return c.json({ message: '없는 사용자예요.' }, 404);
  try {
    const user = await updateProfile(userId, { department });
    getIo().emit('user:updated', publicProfile(user));
    if ((rows[0].department ?? null) !== department) await audit(c.get('user'), 'department', await personLabel(userId), `${rows[0].department ?? '부서 없음'} → ${department ?? '부서 없음'}`);
    return c.json({ user: publicProfile(user) });
  } catch (err) {
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    throw err;
  }
});

// 사람 한 명 (봇 · 없는 사람이면 null) — 아래 직책 · 권한 바꾸기에서
async function findPerson(userId) {
  const [rows] = await pool.query("SELECT id, role, position, title FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  return rows[0] ?? null;
}
const announce = async (userId) => {
  const [rows] = await pool.query('SELECT id, nickname, department, role, position, title, avatar_url AS avatarUrl FROM users WHERE id = ?', [userId]);
  const user = publicProfile(rows[0]);
  getIo().emit('user:updated', user); // 조직도 · 프로필 카드 · 그 사람 화면(메뉴에 관리자 페이지 보이기 등)이 바로 바뀜
  return user;
};

// PUT /api/admin/users/:userId/position  { title: '대리' | null } → { user }   (관리자 이상)
// 직책 목록(positions)에 있는 이름만. 직책을 주면 그 직책의 팀원 · 팀장급(level)으로 users.position 도 맞춤
//   → 결재선 자동 채움 · 전결 · 주간보고 확인은 예전처럼 position 으로. 비우면 직책 없음 · 팀원
router.put('/users/:userId{[0-9]+}/position', async (c) => {
  const userId = Number(c.req.param('userId'));
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  const title = b.title ? String(b.title) : null;
  let level = '사원';
  if (title) {
    const [[pos]] = await pool.query('SELECT level FROM positions WHERE name = ?', [title]);
    if (!pos) return c.json({ message: '직책 목록에 없는 직책이에요.' }, 400);
    level = pos.level;
  }
  const person = await findPerson(userId);
  if (!person) return c.json({ message: '없는 사용자예요.' }, 404);
  await pool.query('UPDATE users SET title = ?, position = ? WHERE id = ?', [title, level, userId]);
  if ((person.title ?? '') !== (title ?? '')) await audit(c.get('user'), 'position', await personLabel(userId), `${person.title ?? '직책 없음'} → ${title ?? '직책 없음'}`);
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
  await audit(c.get('user'), 'role', await personLabel(userId), `${ROLE_KO[person.role] ?? person.role} → ${ROLE_KO[b.role]}`);
  return c.json({ user: await announce(userId) });
});

// ── 부서 관리 (관리자 페이지 '조직' 탭, 2026-12-11) ──
// 부서 이름은 사람 · 부서방 · 드라이브 권한 · 공지 · 공문 등에 이름으로 연결돼 있고 모두 ON UPDATE CASCADE
//   → 이름을 바꾸면 DB 가 같이 바꿔 줌. 부서방의 방 이름(rooms.name)만 따로 바꾼다
// 지우기는 사람이 없는 부서만 (지우면 그 부서 공지 · 결재 규칙 · 드라이브 부서 권한 · 일정 공유도 같이 지워짐 — ON DELETE CASCADE)
const deptName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const checkDeptName = (name) => (!name ? '부서 이름을 적어 주세요.' : name.length > 30 ? '부서 이름은 30자까지예요.' : name === '부서 없음' ? '다른 이름으로 적어 주세요.' : null);
const isUniqueError = (err) => /UNIQUE/i.test(String(err?.message ?? err));
const departmentsChanged = () => getIo().emit('departments:changed'); // 화면의 부서 목록(useDepartments)이 다시 받음

// GET /api/admin/departments → { departments: [{ id, name, sortOrder, people }] }
router.get('/departments', async (c) => {
  const [rows] = await pool.query(
    "SELECT d.id, d.name, d.sort_order AS sortOrder, (SELECT COUNT(*) FROM users u WHERE u.department = d.name AND u.role <> 'bot') AS people FROM departments d ORDER BY d.sort_order, d.name",
  );
  return c.json({ departments: rows.map((d) => ({ ...d, people: Number(d.people) })) });
});

// POST /api/admin/departments { name } → 201 { department } — 맨 뒤에 붙음
router.post('/departments', async (c) => {
  const name = deptName((await c.req.json().catch(() => ({})))?.name);
  const error = checkDeptName(name);
  if (error) return c.json({ message: error }, 400);
  try {
    const [res] = await pool.query('INSERT INTO departments (name, sort_order) VALUES (?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM departments))', [name]);
    departmentsChanged();
    await audit(c.get('user'), 'dept_create', name);
    return c.json({ department: { id: res.insertId, name, people: 0 } }, 201);
  } catch (err) {
    if (isUniqueError(err)) return c.json({ message: '이미 있는 부서예요.' }, 409);
    throw err;
  }
});

// PUT /api/admin/departments/order { ids: [부서 id …] } → { ok } — 보이는 순서 (조직도 · 고르기 목록)
router.put('/departments/order', async (c) => {
  const ids = (await c.req.json().catch(() => ({})))?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every((n) => Number.isSafeInteger(n) && n > 0)) return c.json({ message: '부서 순서를 다시 보내 주세요.' }, 400);
  await batch(ids.map((id, i) => ['UPDATE departments SET sort_order = ? WHERE id = ?', [i + 1, id]])); // 한 번에 (중간에 실패하면 모두 그대로)
  departmentsChanged();
  const [order] = await pool.query('SELECT name FROM departments ORDER BY sort_order, name');
  await audit(c.get('user'), 'dept_order', '부서 순서', order.map((d) => d.name).join(' · '));
  return c.json({ ok: true });
});

// PUT /api/admin/departments/:id { name } → { department } — 이름 바꾸기
router.put('/departments/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const name = deptName((await c.req.json().catch(() => ({})))?.name);
  const error = checkDeptName(name);
  if (error) return c.json({ message: error }, 400);
  const [[old]] = await pool.query('SELECT name FROM departments WHERE id = ?', [id]);
  if (!old) return c.json({ message: '없는 부서예요.' }, 404);
  if (old.name === name) return c.json({ department: { id, name } });
  try {
    await pool.query('UPDATE departments SET name = ? WHERE id = ?', [name, id]); // 사람 · 부서방 · 권한 … 은 CASCADE 로 같이
  } catch (err) {
    if (isUniqueError(err)) return c.json({ message: '이미 있는 부서 이름이에요.' }, 409);
    throw err;
  }
  await pool.query("UPDATE rooms SET name = ? WHERE type = 'department' AND department = ?", [name, name]);
  // 그 부서 사람들: 이름 옆 부서 · 부서방 이름이 바로 바뀌게 (user:updated 를 받으면 방 목록도 다시 받음)
  const [people] = await pool.query("SELECT id, nickname, department, role, position, title, avatar_url AS avatarUrl FROM users WHERE department = ? AND role <> 'bot'", [name]);
  for (const p of people) getIo().emit('user:updated', publicProfile(p));
  departmentsChanged();
  await audit(c.get('user'), 'dept_rename', name, `${old.name} → ${name} (${people.length}명)`);
  return c.json({ department: { id, name } });
});

// DELETE /api/admin/departments/:id → { ok } — 사람이 없는 부서만
router.delete('/departments/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const [[dept]] = await pool.query("SELECT d.name, (SELECT COUNT(*) FROM users u WHERE u.department = d.name AND u.role <> 'bot') AS people FROM departments d WHERE d.id = ?", [id]);
  if (!dept) return c.json({ message: '없는 부서예요.' }, 404);
  if (Number(dept.people) > 0) return c.json({ message: `${dept.name}에 ${dept.people}명이 있어요. 먼저 다른 부서로 옮겨 주세요.` }, 409);
  await pool.query('DELETE FROM departments WHERE id = ?', [id]);
  departmentsChanged();
  await audit(c.get('user'), 'dept_delete', dept.name);
  return c.json({ ok: true });
});

// ── 직책 목록 (관리자 페이지 '조직' 탭, 2026-12-11) ──
// 보기는 관리자 이상(사람에게 직책을 줄 때 고름), 만들기 · 바꾸기 · 지우기는 최종 관리자만 (회사마다 직책이 달라서)
//   level: '사원' 팀원 / '팀장' 팀장급 — 결재선 자동 채움 · 전결 · 주간보고 확인에서 팀장처럼 볼지
//   이름을 바꾸면 users.title 은 CASCADE, 팀원 · 팀장급을 바꾸면 그 직책인 사람들의 users.position 도 맞춤
const LEVELS = ['사원', '팀장'];
const LEVEL_KO = { 사원: '팀원', 팀장: '팀장급' };
const ownerGate = (c) => (isOwner(c.get('user')) ? null : c.json({ message: '직책 목록은 최종 관리자만 바꿀 수 있어요.' }, 403));
const checkPosName = (name) => (!name ? '직책 이름을 적어 주세요.' : name.length > 20 ? '직책 이름은 20자까지예요.' : null);
const positionsChanged = () => getIo().emit('positions:changed');

// GET /api/admin/positions → { positions: [{ id, name, level, sortOrder, people }] }
router.get('/positions', async (c) => {
  const [rows] = await pool.query(
    "SELECT p.id, p.name, p.level, p.sort_order AS sortOrder, (SELECT COUNT(*) FROM users u WHERE u.title = p.name AND u.role <> 'bot') AS people FROM positions p ORDER BY p.sort_order, p.name",
  );
  return c.json({ positions: rows.map((p) => ({ ...p, people: Number(p.people) })) });
});

// POST /api/admin/positions { name, level } → 201 { position } — 맨 뒤에
router.post('/positions', async (c) => {
  const denied = ownerGate(c);
  if (denied) return denied;
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  const name = deptName(b.name);
  const error = checkPosName(name);
  if (error) return c.json({ message: error }, 400);
  const level = LEVELS.includes(b.level) ? b.level : '사원';
  try {
    const [res] = await pool.query('INSERT INTO positions (name, level, sort_order) VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM positions))', [name, level]);
    positionsChanged();
    await audit(c.get('user'), 'pos_create', name, LEVEL_KO[level]);
    return c.json({ position: { id: res.insertId, name, level, people: 0 } }, 201);
  } catch (err) {
    if (isUniqueError(err)) return c.json({ message: '이미 있는 직책이에요.' }, 409);
    throw err;
  }
});

// PUT /api/admin/positions/order { ids } → { ok }
router.put('/positions/order', async (c) => {
  const denied = ownerGate(c);
  if (denied) return denied;
  const ids = (await c.req.json().catch(() => ({})))?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((n) => Number.isSafeInteger(n) && n > 0)) return c.json({ message: '직책 순서를 다시 보내 주세요.' }, 400);
  await batch(ids.map((id, i) => ['UPDATE positions SET sort_order = ? WHERE id = ?', [i + 1, id]]));
  positionsChanged();
  const [order] = await pool.query('SELECT name FROM positions ORDER BY sort_order, name');
  await audit(c.get('user'), 'pos_order', '직책 순서', order.map((p) => p.name).join(' · '));
  return c.json({ ok: true });
});

// PUT /api/admin/positions/:id { name?, level? } → { position }
router.put('/positions/:id{[0-9]+}', async (c) => {
  const denied = ownerGate(c);
  if (denied) return denied;
  const id = Number(c.req.param('id'));
  const b = (await c.req.json().catch(() => ({}))) ?? {};
  const [[old]] = await pool.query('SELECT name, level FROM positions WHERE id = ?', [id]);
  if (!old) return c.json({ message: '없는 직책이에요.' }, 404);
  const name = b.name === undefined ? old.name : deptName(b.name);
  const error = checkPosName(name);
  if (error) return c.json({ message: error }, 400);
  const level = b.level === undefined ? old.level : b.level;
  if (!LEVELS.includes(level)) return c.json({ message: '팀원 · 팀장급 중에서 골라 주세요.' }, 400);
  try {
    await pool.query('UPDATE positions SET name = ?, level = ? WHERE id = ?', [name, level, id]); // users.title 은 CASCADE
  } catch (err) {
    if (isUniqueError(err)) return c.json({ message: '이미 있는 직책 이름이에요.' }, 409);
    throw err;
  }
  if (level !== old.level) await pool.query('UPDATE users SET position = ? WHERE title = ?', [level, name]);
  const [people] = await pool.query("SELECT id, nickname, department, role, position, title, avatar_url AS avatarUrl FROM users WHERE title = ? AND role <> 'bot'", [name]);
  for (const p of people) getIo().emit('user:updated', publicProfile(p));
  positionsChanged();
  if (name !== old.name) await audit(c.get('user'), 'pos_rename', name, `${old.name} → ${name} (${people.length}명)`);
  if (level !== old.level) await audit(c.get('user'), 'pos_level', name, `${LEVEL_KO[old.level]} → ${LEVEL_KO[level]} (${people.length}명)`);
  return c.json({ position: { id, name, level } });
});

// DELETE /api/admin/positions/:id → { ok } — 그 직책인 사람이 없을 때만
router.delete('/positions/:id{[0-9]+}', async (c) => {
  const denied = ownerGate(c);
  if (denied) return denied;
  const id = Number(c.req.param('id'));
  const [[pos]] = await pool.query("SELECT p.name, (SELECT COUNT(*) FROM users u WHERE u.title = p.name AND u.role <> 'bot') AS people FROM positions p WHERE p.id = ?", [id]);
  if (!pos) return c.json({ message: '없는 직책이에요.' }, 404);
  if (Number(pos.people) > 0) return c.json({ message: `${pos.name} 직책인 사람이 ${pos.people}명 있어요. 먼저 다른 직책으로 바꿔 주세요.` }, 409);
  await pool.query('DELETE FROM positions WHERE id = ?', [id]);
  positionsChanged();
  await audit(c.get('user'), 'pos_delete', pos.name);
  return c.json({ ok: true });
});

// ── 보안 등록 필수 (관리자 페이지 '정책' 탭, 2026-12-18) ──
// 켜면 보안 서약 + 본인 확인 수단(인증 메일 · OTP · 이 주소의 패스키) 하나 이상이 없는 사람은 설정 › 보안만 쓸 수 있음 (securityGate.js)
const rpIdOf = (c) => {
  try {
    return rpFromRequest(c).rpID;
  } catch {
    return null;
  }
};
// GET /api/admin/security-policy → { required, total, ready, unready, meReady }
router.get('/security-policy', async (c) => {
  const p = await gatePreview(rpIdOf(c));
  return c.json({ required: await isSecurityRequired(), total: p.total, ready: p.ready, unready: p.unready, meReady: p.readyIds.has(c.get('user').id) });
});
// PUT /api/admin/security-policy { required } → { required }  (최종 관리자만)
router.put('/security-policy', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ message: '보안 정책은 최종 관리자만 바꿀 수 있어요.' }, 403);
  const { required } = (await c.req.json().catch(() => ({}))) ?? {};
  if (typeof required !== 'boolean') return c.json({ message: '켜기 · 끄기 값이 필요해요.' }, 400);
  const before = await isSecurityRequired();
  await setSecurityRequired(required);
  if (before !== required) {
    const p = await gatePreview(rpIdOf(c));
    await audit(c.get('user'), 'security_required', '보안 등록 필수', `${before ? '켬' : '끔'} → ${required ? `켬 (막히는 사람 ${p.unready}명)` : '끔'}`);
  }
  return c.json({ required });
});

// ── 구글 연결 유지기간 (관리자 페이지 '계정' 탭, 관리자 이상, 2026-12-17) ──
// days: 1~3650 일, null = 무제한. 연결한 날부터 사람마다 따로 세고, 이미 연결한 사람에게도 바로 적용
const badDays = (c) => c.json({ message: `유지기간은 1~${MAX_LINK_DAYS}일 사이의 숫자로 적어 주세요.` }, 400);
const daysLabel = (days) => (days === null ? '무제한' : `${days}일`);
// GET /api/admin/google-expiry → { days, connected }
router.get('/google-expiry', async (c) => c.json({ days: await getLinkDays(), connected: (await expiryPreview(null)).connected }));
// GET /api/admin/google-expiry/preview?days=30 → { connected, expiring, docs } — 저장하면 바로 끊기는 사람 수 · 그 사람들의 구글 문서 수
router.get('/google-expiry/preview', async (c) => {
  const days = parseLinkDays(Number(c.req.query('days') || NaN));
  return days === undefined ? badDays(c) : c.json(await expiryPreview(days));
});
// PUT /api/admin/google-expiry { days } → { days, expired } — 저장하고 이미 지난 연결은 바로 끊음
router.put('/google-expiry', async (c) => {
  const days = parseLinkDays(((await c.req.json().catch(() => ({}))) ?? {}).days);
  if (days === undefined) return badDays(c);
  const before = await getLinkDays();
  await setLinkDays(days);
  const expired = await expireDue();
  if (before !== days || expired) await audit(c.get('user'), 'google_expiry', '구글 연결 유지기간', `${daysLabel(before)} → ${daysLabel(days)}${expired ? ` (${expired}명 만료)` : ''}`);
  return c.json({ days, expired });
});

// ── 사용자 (관리자 이상, 2026-12-17) — 접속 상태 · 로그인 기록 · 강제 로그아웃 (admin.sessions.js) ──
// GET /api/admin/sessions → { users: [{ id, …, state, lastLoginAt, lastIp, lastDevice, endedAt, endReason }], onlineKnown }
router.get('/sessions', async (c) => c.json(await listSessions()));
// GET /api/admin/users/:userId/sessions → { user, onlineKnown, logs: [{ id, at, result, ip, device, endedAt, endReason }], trusted: [...] } 최근 30개
//   trusted: 그 사람의 기억된 브라우저 (2026-12-18, 로그인 2차 인증을 건너뛰는 브라우저 — trust.service listTrust)
//   표가 아직 없어도(마이그레이션 전) 나머지는 보이게 빈 목록
router.get('/users/:userId{[0-9]+}/sessions', async (c) => {
  const userId = Number(c.req.param('userId'));
  const data = await personSessions(userId);
  if (!data) return c.json({ message: '없는 사용자예요.' }, 404);
  const trusted = await listTrust(userId).catch((err) => {
    console.error('[admin] 기억된 브라우저 읽기 실패', err);
    return [];
  });
  return c.json({ ...data, trusted });
});

// 기억된 브라우저 해제 (2026-12-18): 노트북 분실 · 퇴사 때 관리자가 바로 끊을 수 있게. 다음 로그인 때 그 브라우저에서 다시 2차 인증
//   관리자 · 최종 관리자 계정은 최종 관리자만 (강제 로그아웃과 같은 규칙)
async function trustTarget(c) {
  const userId = Number(c.req.param('userId'));
  const [[target]] = await pool.query("SELECT role FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  if (!target) return { denied: c.json({ message: '없는 사용자예요.' }, 404) };
  if (userId !== c.get('user').id && isAdmin(target) && !isOwner(c.get('user'))) return { denied: c.json({ message: '관리자 계정은 최종 관리자만 해제할 수 있어요.' }, 403) };
  return { userId };
}
// DELETE /api/admin/users/:userId/trusted-browsers/:id → { ok }  하나 해제
router.delete('/users/:userId{[0-9]+}/trusted-browsers/:id{[0-9]+}', async (c) => {
  const t = await trustTarget(c);
  if (t.denied) return t.denied;
  if (!(await revokeTrust(t.userId, Number(c.req.param('id'))))) return c.json({ message: '이미 해제된 브라우저예요.' }, 404);
  await audit(c.get('user'), 'trust_revoke', await personLabel(t.userId), '기억된 브라우저 1개');
  return c.json({ ok: true });
});
// DELETE /api/admin/users/:userId/trusted-browsers → { removed }  전부 해제
router.delete('/users/:userId{[0-9]+}/trusted-browsers', async (c) => {
  const t = await trustTarget(c);
  if (t.denied) return t.denied;
  const removed = await revokeAllTrust(t.userId);
  if (removed) await audit(c.get('user'), 'trust_revoke', await personLabel(t.userId), `기억된 브라우저 ${removed}개 전부`);
  return c.json({ removed });
});
// POST /api/admin/users/:userId/logout → { ok } — 강제 로그아웃: 열린 화면을 바로 닫고 지금 토큰을 무효로 (다시 로그인은 할 수 있음)
router.post('/users/:userId{[0-9]+}/logout', async (c) => {
  const userId = Number(c.req.param('userId'));
  if (userId === c.get('user').id) return c.json({ message: '나는 로그아웃 버튼으로 로그아웃해 주세요.' }, 400);
  const [[target]] = await pool.query("SELECT role, session_id AS sid FROM users WHERE id = ? AND role <> 'bot'", [userId]);
  if (!target) return c.json({ message: '없는 사용자예요.' }, 404);
  // 관리자 · 최종 관리자는 최종 관리자만 (임시 비밀번호와 같은 규칙)
  if (isAdmin(target) && !isOwner(c.get('user'))) return c.json({ message: '관리자 계정은 최종 관리자만 로그아웃시킬 수 있어요.' }, 403);
  // 중복 로그인 허용 (0029) 뒤로는 그 사람의 모든 기기 · 브라우저를 끊음
  const ended = await endAllSessions(userId, 'forced');
  if (!ended) return c.json({ message: '로그인된 곳이 없어요.' }, 409);
  await audit(c.get('user'), 'force_logout', await personLabel(userId), `${ended}곳`);
  return c.json({ ok: true, ended });
});

// ── 로그 (관리자 이상) ──
// GET /api/admin/logs/:kind?offset&limit&q → { logs: [{ id, at, who, action, target, detail }], more }
//   kind: admin(관리자 작업) · drive(드라이브 활동) · work(결재 · 공문 처리) · login(로그인 성공 · 실패)
const pageArgs = (c) => ({
  offset: Math.max(0, Math.min(100000, Number(c.req.query('offset')) || 0)),
  limit: Math.max(1, Math.min(100, Number(c.req.query('limit')) || 50)),
  q: c.req.query('q') ?? '',
});
router.get('/logs/:kind', async (c) => {
  const kind = c.req.param('kind');
  if (!LOG_KINDS.includes(kind)) return c.json({ message: '없는 기록 종류예요.' }, 404);
  return c.json(await listLogs(kind, pageArgs(c)));
});

// ── 대시보드 (관리자 이상) — 운영 요약. 자세히 보기(데이터 탭 연결)는 화면에서 최종 관리자에게만 ──
// GET /api/admin/ops → { at, alerts, services, kpis, week, … } (admin.ops.js)
router.get('/ops', async (c) => c.json({ ...(await opsSummary()), owner: isOwner(c.get('user')) }));
// POST /api/admin/ops/chat-flags/:id/review { result: ok | warn | critical, note } → { ok } — 채팅 신고 · 금칙어 '확인하기' 창 (2026-12-18, 0026)
//   정상(문제 없음 · 오탐) · 주의 · 경고 중 하나를 고르고 사유(1~200자)를 적으면 처리 끝 → 대시보드 목록에서 빠짐. 이미 확인한 것이면 409
router.post('/ops/chat-flags/:id{[0-9]+}/review', async (c) => {
  const { result, note } = await c.req.json().catch(() => ({}));
  if (!REVIEW_RESULTS[result]) return c.json({ message: '정상 · 주의 · 경고 중에서 골라 주세요.' }, 400);
  const text = String(note ?? '').trim();
  if (!text) return c.json({ message: '확인한 사유를 적어 주세요.' }, 400);
  if (text.length > REVIEW_NOTE_MAX) return c.json({ message: `사유는 ${REVIEW_NOTE_MAX}자까지예요.` }, 400);
  const flag = await reviewFlag(Number(c.req.param('id')), c.get('user').id, result, text);
  if (!flag) return c.json({ message: '없거나 이미 확인한 기록이에요.' }, 409);
  await audit(c.get('user'), 'chat_flag', `${flag.room ?? '지운 방'} · ${flag.who ?? '알 수 없음'}`, `${flag.kind === 'report' ? '신고' : '금칙어'} — ${flag.reason} → ${REVIEW_RESULTS[result]}: ${text}`);
  return c.json({ ok: true });
});
// POST /api/admin/ops/reports/:id/handle { state: doing | done, reply } → { ok } — 오류 신고 '처리하기' 창 (2026-12-18, 0028)
//   처리 중 / 처리 완료 + 답변(1~500자). 처리 완료면 보낸 사람에게 알림 + 대시보드 목록에서 빠짐. 이미 처리 완료면 409
router.post('/ops/reports/:id{[0-9]+}/handle', async (c) => {
  const { state, reply } = await c.req.json().catch(() => ({}));
  const r = await handleReport(Number(c.req.param('id')), c.get('user'), state, reply);
  if (!r.report) return c.json({ message: r.message }, r.status);
  await audit(c.get('user'), 'ops_report', `#${r.report.id} ${r.report.title}`, `${r.report.who} → ${HANDLE_STATES[state]}: ${r.text}`);
  return c.json({ ok: true });
});
// 금칙어 목록 (2026-12-18, profanity.js) — 걸려도 보내기는 막지 않고 위 '채팅에서 확인할 것'에 기록만. 바꾸면 최대 1분 뒤 반영
// GET /api/admin/banned-words → { words: [{ word, source: 'default' | 'custom', on }] }
router.get('/banned-words', async (c) => c.json(await listWords()));
// POST /api/admin/banned-words { word } → 201 { word } (기본 목록에서 뺐던 낱말이면 다시 켜기)
router.post('/banned-words', async (c) => {
  const { word } = await c.req.json().catch(() => ({}));
  const r = await addWord(word, c.get('user').id);
  if (!r.word) return c.json({ message: r.message }, r.status);
  await audit(c.get('user'), 'banned_word', r.word, '금칙어 더함');
  return c.json({ word: r.word }, 201);
});
// DELETE /api/admin/banned-words/:word → { word } (기본 목록 낱말이면 꺼 두기)
router.delete('/banned-words/:word', async (c) => {
  const r = await removeWord(c.req.param('word'), c.get('user').id);
  if (!r.word) return c.json({ message: r.message }, r.status);
  await audit(c.get('user'), 'banned_word', r.word, '금칙어 뺌');
  return c.json({ word: r.word });
});

// ── 데이터 (최종 관리자만) — 현황 · 보기(읽기 전용, 비밀 칸 가림) · 정해 둔 정리 ──
const ownerOnly = (c) => (isOwner(c.get('user')) ? null : c.json({ message: '데이터 관리는 최종 관리자만 볼 수 있어요.' }, 403));
// GET /api/admin/data → { db, storage, tables }
router.get('/data', async (c) => ownerOnly(c) ?? c.json(await dataOverview()));
// GET /api/admin/data/search?q= → { q, results: [{ name, label, area, count }] } 모든 표에서 데이터 찾기 (2026-12-21)
router.get('/data/search', async (c) => ownerOnly(c) ?? c.json(await searchAll(c.req.query('q'))));
// GET /api/admin/data/tables/:name?offset&limit&q&sort&dir&days&mins&f → { table, label, columns, rows, rowids, refs, notes, dateColumn, total, all, offset, limit }
router.get('/data/tables/:name{[a-z_0-9]+}', async (c) => {
  const denied = ownerOnly(c);
  if (denied) return denied;
  const { offset, q } = pageArgs(c);
  const data = await tableRows(c.req.param('name'), {
    offset, limit: Math.max(1, Math.min(100, Number(c.req.query('limit')) || 30)), q,
    sort: c.req.query('sort') ?? '', dir: c.req.query('dir') ?? 'desc', days: c.req.query('days') ?? null, mins: c.req.query('mins') ?? null, f: c.req.query('f') ?? '',
  });
  if (!data) return c.json({ message: '없는 표예요.' }, 404);
  if (data.error) return c.json({ message: data.error }, 400);
  return c.json(data);
});
// GET /api/admin/data/tables/:name/rows/:rowid → { table, label, columns, row, refs } (자세히 보기)
router.get('/data/tables/:name{[a-z_0-9]+}/rows/:rowid{[0-9]+}', async (c) => {
  const denied = ownerOnly(c);
  if (denied) return denied;
  const data = await tableRow(c.req.param('name'), Number(c.req.param('rowid')));
  if (!data) return c.json({ message: '없는 줄이에요.' }, 404);
  return c.json(data);
});
// GET /api/admin/data/cleanups → { cleanups: [{ key, label, desc, count }] }
router.get('/data/cleanups', async (c) => ownerOnly(c) ?? c.json({ cleanups: await cleanupList() }));
// POST /api/admin/data/cleanups/:key → { label, deleted }
router.post('/data/cleanups/:key{[a-z0-9-]+}', async (c) => {
  const denied = ownerOnly(c);
  if (denied) return denied;
  const done = await runCleanup(c.req.param('key'));
  if (!done) return c.json({ message: '없는 정리 작업이에요.' }, 404);
  await audit(c.get('user'), 'cleanup', done.label, `${done.deleted}줄 지움`);
  return c.json(done);
});

export default router;
