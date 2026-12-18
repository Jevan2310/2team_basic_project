// 로그인 2차 인증 · 기억된 브라우저 (2026-12-18): 실제 migrations 를 메모리 SQLite 에 넣고 trust.service 를 그대로 돌린다
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { signToken, verifyToken } from '../src/modules/auth/auth.service.js';
import {
  signTicket,
  readTicket,
  loginMethods,
  claimTrust,
  touchTrust,
  rememberBrowser,
  listTrust,
  revokeTrust,
  revokeAllTrust,
  TRUST_MAX_PER_USER,
} from '../src/modules/auth/trust.service.js';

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

const ID = 201;
const OTHER = 202;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// 기억의 마지막 사용 · 만료 시각을 과거로 돌리기 (날짜 계산은 서버와 같은 KST 글자)
const setTimes = (sqlLastUsed, sqlExpires) =>
  db.prepare(`UPDATE trusted_browsers SET last_used_at = datetime('now', '+9 hours', ?), expires_at = datetime('now', '+9 hours', ?)`).run(sqlLastUsed, sqlExpires);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (201, 'u201', 'x', '사람201', 'me@company.com'), (202, 'u202', 'x', '사람202', NULL)").run();
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare } });
});

test('2차 인증 표: 읽히고, 로그인 토큰으로는 못 씀 (반대도)', async () => {
  const ticket = await signTicket(ID, { remember: true });
  assert.deepEqual(await readTicket(ticket), { userId: ID, remember: true });
  assert.deepEqual(await readTicket(await signTicket(ID)), { userId: ID, remember: false });
  await assert.rejects(verifyToken(ticket)); // 표를 Authorization 에 넣어도 거절 (열쇠가 다름)
  assert.equal(await readTicket(await signToken({ id: ID }, 'sid1')), null); // 로그인 토큰은 표가 아님
  assert.equal(await readTicket('엉터리'), null);
});

test('로그인 수단: 등록한 것만 (회사 메일 인증 · OTP · 지금 주소의 패스키)', async () => {
  assert.deepEqual(await loginMethods(ID, 'localhost'), []);
  db.prepare("UPDATE users SET work_email_verified = 'me@company.com' WHERE id = 201").run();
  assert.deepEqual(await loginMethods(ID, 'localhost'), ['email']);
  db.prepare("UPDATE users SET otp_enabled_at = '2026-12-18 10:00:00' WHERE id = 201").run();
  db.prepare("INSERT INTO passkeys (user_id, credential_id, public_key, name, rp_id) VALUES (201, 'cred1', 'pk', '노트북', 'localhost')").run();
  assert.deepEqual(await loginMethods(ID, 'localhost'), ['email', 'otp', 'passkey']);
  assert.deepEqual(await loginMethods(ID, 'teamtalk.example.dev'), ['email', 'otp']); // 다른 주소에서 만든 패스키는 못 씀
  assert.deepEqual(await loginMethods(ID, null), ['email', 'otp']);
  assert.deepEqual(await loginMethods(OTHER, 'localhost'), []);
});

test('기억하기 → 그 사람 · 그 기억표로만 통과, DB 에는 해시만', async () => {
  const token = (await rememberBrowser(ID, { userAgent: CHROME, ip: '1.2.3.4' })).token;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(!db.prepare('SELECT token_hash FROM trusted_browsers').get().token_hash.includes(token));
  assert.equal(Boolean(await claimTrust(ID, token)), true);
  assert.equal(Boolean(await claimTrust(OTHER, token)), false); // 다른 사람이 그 브라우저에서 로그인하면 기억 안 됨
  assert.equal(Boolean(await claimTrust(ID, 'f'.repeat(64))), false);
  assert.equal(Boolean(await claimTrust(ID, undefined)), false);
  const [b] = await listTrust(ID, token);
  assert.equal(b.device, 'Chrome · Windows');
  assert.equal(b.ip, '1.2.3.4');
  assert.equal(b.current, true);
  assert.equal((await listTrust(ID))[0].current, false);
});

test('7일 동안 안 쓰면 풀림, 쓰면 다시 7일 — 그래도 30일이 지나면 끝', async () => {
  const token = (await rememberBrowser(ID)).token;
  setTimes('-6 days', '+20 days');
  assert.equal(Boolean(await touchTrust(ID, token)), true); // 6일째 씀 → 시계 다시 0
  setTimes('-8 days', '+20 days');
  assert.equal(Boolean(await claimTrust(ID, token)), false); // 8일 동안 안 씀 → 풀림
  assert.equal(Boolean(await touchTrust(ID, token)), false); // 풀린 것은 touch 로 살아나지 않음
  assert.deepEqual(await listTrust(ID), []); // 목록에도 안 나옴
  const again = (await rememberBrowser(ID)).token;
  setTimes('-1 days', '-1 minutes'); // 어제도 썼지만 30일이 지남
  assert.equal(Boolean(await claimTrust(ID, again)), false);
});

test(`한 사람 최대 ${TRUST_MAX_PER_USER}개 — 넘으면 가장 오래 안 쓴 것부터 지움`, async () => {
  const tokens = [];
  for (let i = 0; i < TRUST_MAX_PER_USER; i++) {
    tokens.push((await rememberBrowser(ID)).token);
    // 앞에 만든 것일수록 오래전에 쓴 것으로
    db.prepare("UPDATE trusted_browsers SET last_used_at = datetime('now', '+9 hours', ?) WHERE id = (SELECT MAX(id) FROM trusted_browsers)").run(`-${TRUST_MAX_PER_USER - i} hours`);
  }
  (await rememberBrowser(OTHER)).token; // 다른 사람 것은 개수에 안 셈
  const newest = (await rememberBrowser(ID)).token;
  assert.equal((await listTrust(ID)).length, TRUST_MAX_PER_USER);
  assert.equal(Boolean(await claimTrust(ID, tokens[0])), false); // 가장 오래 안 쓴 것이 빠짐
  assert.equal(Boolean(await claimTrust(ID, tokens[1])), true);
  assert.equal(Boolean(await claimTrust(ID, newest)), true);
  assert.equal((await listTrust(OTHER)).length, 1);
});

test('해제: 하나 (내 것만) · 전부', async () => {
  const a = (await rememberBrowser(ID)).token;
  const b = (await rememberBrowser(ID)).token;
  const theirs = (await rememberBrowser(OTHER)).token;
  const [first] = await listTrust(ID, a);
  const otherId = (await listTrust(OTHER))[0].id;
  assert.equal(await revokeTrust(ID, otherId), false); // 남의 것은 못 지움
  assert.equal(Boolean(await claimTrust(OTHER, theirs)), true);
  const aId = (await listTrust(ID, a)).find((x) => x.current).id;
  assert.ok(first);
  assert.equal(await revokeTrust(ID, aId), true);
  assert.equal(Boolean(await claimTrust(ID, a)), false);
  assert.equal(Boolean(await claimTrust(ID, b)), true);
  assert.equal(await revokeAllTrust(ID), 1);
  assert.equal(Boolean(await claimTrust(ID, b)), false);
  assert.equal(Boolean(await claimTrust(OTHER, theirs)), true);
});
