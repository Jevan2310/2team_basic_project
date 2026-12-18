// 이메일 인증: 실제 migrations 를 메모리 SQLite 에 넣고 서비스 코드를 그대로 돌린다 (메일은 시연 모드 — GMAIL_* 없음)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { emailStatus, sendEmailCode, checkEmailCode, isWorkEmailVerified, maskEmail } from '../src/modules/security/email.service.js';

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

const ID = 101;
const ago = (sec) => db.prepare("UPDATE email_codes SET created_at = datetime('now', '+9 hours', ?) WHERE user_id = ?").run(`-${sec} seconds`, ID);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (101, 'u101', 'x', '사람101', 'Me@Company.com')").run();
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare } });
});

test('가리기', () => {
  assert.equal(maskEmail('name@company.com'), 'na**@company.com');
  assert.equal(maskEmail('ab@x.com'), 'ab**@x.com');
});

test('보내기(시연 모드) → 틀린 코드 → 맞는 코드 → 인증됨, 코드는 해시만', async () => {
  assert.equal((await emailStatus(ID)).workVerified, false);
  const sent = await sendEmailCode(ID);
  assert.equal(sent.demo, true);
  assert.equal(sent.sentTo, 'me**@company.com');
  assert.match(sent.demoCode, /^\d{6}$/);
  assert.ok(!db.prepare('SELECT code_hash FROM email_codes').get().code_hash.includes(sent.demoCode));
  const wrong = sent.demoCode === '000000' ? '111111' : '000000';
  await assert.rejects(checkEmailCode(ID, wrong), /4번 남음/);
  assert.deepEqual(await checkEmailCode(ID, ` ${sent.demoCode} `), { ok: true, email: 'me@company.com' });
  const s = await emailStatus(ID);
  assert.equal(s.workVerified, true);
  assert.ok(s.workVerifiedAt);
  assert.equal(await isWorkEmailVerified(ID), true);
  await assert.rejects(checkEmailCode(ID, sent.demoCode), /먼저 코드를/); // 한 번 쓰면 끝
  await assert.rejects(sendEmailCode(ID), /이미 인증된/);
});

test('회사 메일을 바꾸면 자동으로 인증 풀림, 대소문자만 다르면 그대로', async () => {
  const { demoCode } = await sendEmailCode(ID);
  await checkEmailCode(ID, demoCode);
  db.prepare("UPDATE users SET work_email = 'me@company.com' WHERE id = 101").run();
  assert.equal((await emailStatus(ID)).workVerified, true);
  db.prepare("UPDATE users SET work_email = 'other@company.com' WHERE id = 101").run();
  assert.equal((await emailStatus(ID)).workVerified, false);
});

test('변경: 새 주소로 코드 → 맞히기 전에는 안 바뀌고, 맞히면 새 주소로 바뀌며 인증됨', async () => {
  const { demoCode: first } = await sendEmailCode(ID);
  await checkEmailCode(ID, first); // 지금 주소 인증
  ago(61);
  const sent = await sendEmailCode(ID, 'settings', { newEmail: ' New@Company.com ' });
  assert.equal(sent.sentTo, 'ne**@company.com');
  assert.equal(db.prepare('SELECT work_email FROM users WHERE id = 101').get().work_email, 'me@company.com'); // 아직 안 바뀜 (인증할 때 소문자로 맞춰짐)
  assert.equal((await emailStatus(ID)).workVerified, true);
  assert.deepEqual(await checkEmailCode(ID, sent.demoCode), { ok: true, email: 'new@company.com' });
  const s = await emailStatus(ID);
  assert.equal(s.workEmail, 'new@company.com');
  assert.equal(s.workVerified, true);
});

test('변경: 주소 모양 · 다른 사람이 쓰는 주소 · 지금과 같은 주소는 막음', async () => {
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (102, 'u102', 'x', '사람102', 'taken@company.com')").run();
  await assert.rejects(sendEmailCode(ID, 'settings', { newEmail: 'not-mail' }), (e) => e.status === 400);
  await assert.rejects(sendEmailCode(ID, 'settings', { newEmail: 'TAKEN@company.com' }), (e) => e.status === 409 && /이미 다른 사람/.test(e.message));
  const { demoCode } = await sendEmailCode(ID);
  await checkEmailCode(ID, demoCode);
  await assert.rejects(sendEmailCode(ID, 'settings', { newEmail: 'me@company.com' }), /지금 쓰는 메일과 같아요/);
});

test('변경: 코드를 받은 뒤 그 주소를 남이 먼저 쓰면 409', async () => {
  const sent = await sendEmailCode(ID, 'settings', { newEmail: 'race@company.com' });
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (103, 'u103', 'x', '사람103', 'race@company.com')").run();
  await assert.rejects(checkEmailCode(ID, sent.demoCode), (e) => e.status === 409);
  assert.equal(db.prepare('SELECT work_email FROM users WHERE id = 101').get().work_email, 'Me@Company.com');
});

test('다시 보내기는 1분 뒤부터, 다시 보내면 예전 코드는 무효', async () => {
  const first = await sendEmailCode(ID);
  await assert.rejects(sendEmailCode(ID), (e) => e.status === 429 && e.wait > 0);
  ago(61);
  const second = await sendEmailCode(ID);
  if (first.demoCode !== second.demoCode) await assert.rejects(checkEmailCode(ID, first.demoCode), /맞지 않아요/);
  assert.equal((await checkEmailCode(ID, second.demoCode)).ok, true);
});

test('5번 틀리면 맞는 코드도 안 됨, 10분 지나면 끝', async () => {
  const { demoCode } = await sendEmailCode(ID);
  const wrong = demoCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await assert.rejects(checkEmailCode(ID, wrong));
  await assert.rejects(checkEmailCode(ID, demoCode), (e) => e.status === 429);

  ago(61);
  const again = await sendEmailCode(ID);
  db.prepare("UPDATE email_codes SET expires_at = datetime('now', '+9 hours', '-1 seconds')").run();
  await assert.rejects(checkEmailCode(ID, again.demoCode), /시간이 지났어요/);
});

test('구글 메일: 구글 계정 연결 주소와 같으면 인증됨', async () => {
  db.prepare("UPDATE users SET google_email = 'me@gmail.com' WHERE id = 101").run();
  assert.equal((await emailStatus(ID)).googleVerified, false);
  db.prepare("INSERT INTO google_accounts (user_id, google_email, refresh_token, scope) VALUES (101, 'ME@gmail.com', 'x', 'x')").run();
  assert.equal((await emailStatus(ID)).googleVerified, true);
});

test('기기 인증용 코드: 인증된 회사 메일이 있어야 보내고, 설정 인증 표시는 안 건드림', async () => {
  await assert.rejects(sendEmailCode(ID, 'device'), (e) => e.status === 409);
  const s = await sendEmailCode(ID);
  await checkEmailCode(ID, s.demoCode);
  const d = await sendEmailCode(ID, 'device');
  assert.equal((await checkEmailCode(ID, d.demoCode, 'device')).ok, true);
  await assert.rejects(sendEmailCode(ID, 'other'), (e) => e.status === 400);
});
