import { Hono } from 'hono';
import { createUser, checkLogin, signToken } from './auth.service.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { checkProfile, cleanContact, isUnknownDepartment, UNKNOWN_DEPARTMENT } from '../users/users.rules.js';
import { createLimiter, tooMany, clientIp } from '../../lib/rateLimit.js';

// 로그인 시도 제한: 같은 곳+같은 아이디 15분에 10번, 같은 곳 전체 15분에 50번 틀리면 막음 / 회원가입 1시간에 20번
const loginPerUser = createLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
const loginPerIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 50 });
const signupPerIp = createLimiter({ windowMs: 60 * 60 * 1000, max: 20 });

const router = new Hono();
const USERNAME_RULE = /^[a-z0-9_]{4,20}$/;

function validateSignup({ username, password, nickname, department, workEmail, googleEmail, officePhone, mobilePhone }) {
  if (!USERNAME_RULE.test(username ?? '')) return '아이디는 영어 소문자·숫자·_ 4~20자예요.';
  if (typeof password !== 'string' || password.length < 6) return '비밀번호는 6자 이상이에요.';
  return checkProfile({ nickname, department, workEmail, googleEmail, officePhone, mobilePhone });
}

const body = (c) => c.req.json().catch(() => ({}));

// POST /api/auth/signup  { username, password, nickname, department?, workEmail, officePhone, googleEmail?, mobilePhone? } → 201 { token, user }
router.post('/signup', async (c) => {
  const ip = clientIp(c);
  const wait = signupPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '회원가입');
  signupPerIp.hit(ip);

  const b = await body(c);
  const error = validateSignup(b ?? {});
  if (error) return c.json({ message: error }, 400);
  try {
    const user = await createUser({
      username: b.username,
      password: b.password,
      nickname: b.nickname.trim(),
      department: b.department?.trim(),
      contact: cleanContact({ workEmail: b.workEmail, googleEmail: b.googleEmail ?? '', officePhone: b.officePhone, mobilePhone: b.mobilePhone ?? '' }),
    });
    return c.json({ token: await signToken(user), user }, 201);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return c.json({ message: '이미 쓰는 아이디예요.' }, 409);
    if (isUnknownDepartment(err)) return c.json({ message: UNKNOWN_DEPARTMENT }, 400);
    throw err;
  }
});

// POST /api/auth/login  { username, password } → { token, user }
router.post('/login', async (c) => {
  const { username, password } = (await body(c)) ?? {};
  const ip = clientIp(c);
  const userKey = `${ip}|${String(username ?? '').toLowerCase()}`;
  const wait = Math.max(loginPerUser.blockedFor(userKey), loginPerIp.blockedFor(ip));
  if (wait) return tooMany(c, wait, '로그인');

  const user = await checkLogin(String(username ?? ''), String(password ?? ''));
  if (!user) {
    loginPerUser.hit(userKey);
    loginPerIp.hit(ip);
    return c.json({ message: '아이디 또는 비밀번호가 틀려요.' }, 401);
  }
  loginPerUser.reset(userKey);
  return c.json({ token: await signToken(user), user });
});

// GET /api/auth/me → { user }
router.get('/me', requireAuth, (c) => c.json({ user: c.get('user') }));

export default router;
