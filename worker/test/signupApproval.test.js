// 가입 승인 (2026-12-18 포너): 실제 migrations 를 메모리 SQLite 에 넣고 요청 → 승인 · 거절 흐름을 확인 (실시간 알림은 가짜)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import {
  MAX_PENDING,
  SignupRequestError,
  createSignupRequest,
  pendingLogin,
  pendingCount,
  listSignupRequests,
  approveSignupRequest,
  rejectSignupRequest,
} from '../src/modules/auth/signupRequest.service.js';
import { CONSENT_ITEMS } from '../../shared/legal.js';

const dir = new URL('../migrations/', import.meta.url);
let db;

function prepare(sql, args = []) {
  const all = () => {
    const st = db.prepare(sql);
    if (st.columns().length) return { results: st.all(...args).map((r) => ({ ...r })), meta: {} };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  return { bind: (...a) => prepare(sql, a), all: async () => all(), now: all };
}
// D1 batch 처럼: 하나라도 실패하면 모두 되돌림
async function batch(stmts) {
  db.exec('BEGIN');
  try {
    const out = stmts.map((s) => s.now());
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const AGREE = Object.fromEntries(CONSENT_ITEMS.map((i) => [i.id, true]));
const PW = 'Sample-pass-42';
const req = (over = {}) => ({
  username: 'newbie',
  password: PW,
  nickname: '새사람',
  contact: { workEmail: 'newbie@corp.test', googleEmail: null, officePhone: '02-000-0000', mobilePhone: null },
  agreements: AGREE,
  ip: '203.0.113.7',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140',
  ...over,
});
const rejects = (p, status) => assert.rejects(p, (err) => err instanceof SignupRequestError && err.status === status);
const one = (sql, ...a) => db.prepare(sql).get(...a);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const add = db.prepare('INSERT OR IGNORE INTO users (id, username, password_hash, nickname, department, role, work_email) VALUES (?, ?, ?, ?, ?, ?, ?)');
  add.run(201, 'boss', 'x', '사장', null, 'owner', 'boss@corp.test');
  add.run(202, 'old1', 'x', '기존', null, 'user', 'old1@corp.test');
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare, batch }, REALTIME: { idFromName: () => 1, get: () => new Proxy({}, { get: () => async () => {} }) } });
});

test('가입하면 users 가 아니라 요청 표에만 쌓이고, 비밀번호는 해시로', async () => {
  await createSignupRequest(req());
  assert.equal(one("SELECT COUNT(*) AS n FROM users WHERE username = 'newbie'").n, 0);
  const r = one("SELECT * FROM signup_requests WHERE username = 'newbie'");
  assert.ok(r.password_hash.startsWith('pbkdf2$'));
  assert.ok(!r.password_hash.includes(PW));
  assert.equal(await pendingCount(), 1);
  const [shown] = await listSignupRequests();
  assert.equal(shown.nickname, '새사람');
  assert.equal(shown.password_hash, undefined); // 관리자 목록에도 해시는 안 나감
  assert.equal(shown.consents, undefined);
});

test('이미 있는 아이디 · 메일, 대기 중인 아이디 · 메일은 거절 (대소문자 무시)', async () => {
  await rejects(createSignupRequest(req({ username: 'old1' })), 409);
  await rejects(createSignupRequest(req({ contact: { workEmail: 'old1@corp.test' } })), 409);
  await createSignupRequest(req());
  await rejects(createSignupRequest(req({ contact: { workEmail: 'other@corp.test' } })), 409); // 같은 아이디가 대기 중
  await rejects(createSignupRequest(req({ username: 'newbie2' })), 409); // 같은 회사 메일이 대기 중
  await rejects(createSignupRequest(req({ username: 'newbie3', contact: { workEmail: 'NEWBIE@corp.test' } })), 409);
});

test('승인 대기 로그인: 비밀번호까지 맞아야 true', async () => {
  await createSignupRequest(req());
  assert.equal(await pendingLogin('newbie', PW), true);
  assert.equal(await pendingLogin('NEWBIE', PW), true);
  assert.equal(await pendingLogin('newbie', 'wrong-pass-1'), false);
  assert.equal(await pendingLogin('nobody', PW), false);
});

test('승인: 계정 생김 (부서 없음 · 일반), 연락처 · 비밀번호 그대로, 동의 시각은 요청 시각, 요청은 지워짐', async () => {
  await createSignupRequest(req());
  db.prepare("UPDATE signup_requests SET created_at = '2026-12-18 09:00:00'").run();
  const { id } = one('SELECT id FROM signup_requests');
  const { user } = await approveSignupRequest(id);
  assert.equal(user.username, 'newbie');
  assert.equal(user.department, null);
  assert.equal(user.role, 'user');
  assert.equal(user.workEmail, 'newbie@corp.test');
  assert.equal(user.officePhone, '02-000-0000');
  assert.equal(await pendingCount(), 0);
  const hash = one("SELECT password_hash AS h FROM users WHERE username = 'newbie'").h;
  assert.ok(hash.startsWith('pbkdf2$'));
  const consents = db.prepare('SELECT doc, version, agreed, agreed_at, ip FROM user_consents WHERE user_id = ? ORDER BY doc').all(user.id);
  assert.equal(consents.length, CONSENT_ITEMS.length);
  for (const c of consents) {
    assert.equal(c.agreed, 1);
    assert.equal(c.agreed_at, '2026-12-18 09:00:00');
    assert.equal(c.ip, '203.0.113.7');
  }
  assert.equal(await pendingLogin('newbie', PW), false); // 이제는 보통 로그인으로
  await rejects(approveSignupRequest(id), 404); // 두 번 승인 안 됨
});

test('승인 직전에 같은 아이디 계정이 생겼으면 409, 아무것도 바뀌지 않음', async () => {
  await createSignupRequest(req());
  const { id } = one('SELECT id FROM signup_requests');
  db.prepare("INSERT INTO users (username, password_hash, nickname) VALUES ('newbie', 'x', '먼저')").run();
  await rejects(approveSignupRequest(id), 409);
  assert.equal(await pendingCount(), 1);
  assert.equal(one("SELECT COUNT(*) AS n FROM user_consents").n, 0);
});

test('거절: 요청만 지워지고 계정은 없음, 같은 아이디로 다시 요청 가능', async () => {
  await createSignupRequest(req());
  const { id } = one('SELECT id FROM signup_requests');
  const r = await rejectSignupRequest(id);
  assert.equal(r.username, 'newbie');
  assert.equal(await pendingCount(), 0);
  assert.equal(one("SELECT COUNT(*) AS n FROM users WHERE username = 'newbie'").n, 0);
  await rejects(rejectSignupRequest(id), 404);
  await createSignupRequest(req());
  assert.equal(await pendingCount(), 1);
});

test(`대기 요청은 회사마다 ${MAX_PENDING}개까지`, async () => {
  const ins = db.prepare("INSERT INTO signup_requests (username, password_hash, nickname, consents) VALUES (?, 'x', 'n', '[]')");
  for (let i = 0; i < MAX_PENDING; i += 1) ins.run(`fill${i}`);
  await rejects(createSignupRequest(req()), 429);
});
