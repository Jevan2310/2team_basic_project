// 보안 등록 필수: 실제 migrations 를 메모리 SQLite 에 넣고 판단 · 서약 · 관리자 미리 보기 · 막을 요청을 확인
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { SECURITY_PLEDGE } from '../../shared/legal.js';
import {
  isSecurityRequired,
  setSecurityRequired,
  securityState,
  isSecurityLocked,
  agreePledge,
  gatePreview,
  allowedWhileLocked,
  _resetGateCache,
} from '../src/modules/security/securityGate.js';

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

const USER = { id: 101, role: 'user' };
const BOT = { id: 900, role: 'bot' };

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (101, 'u101', 'x', '사람101', 'Me@Company.com')").run();
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, role) VALUES (102, 'u102', 'x', '사람102', 'owner')").run();
  db.prepare("INSERT OR IGNORE INTO users (id, username, password_hash, nickname, role) VALUES (900, 'bot900', '!', '봇', 'bot')").run();
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare } });
  _resetGateCache();
});

test('스위치: 기본 꺼짐 → 켜고 끄기', async () => {
  assert.equal(await isSecurityRequired(), false);
  await setSecurityRequired(true);
  assert.equal(await isSecurityRequired(), true);
  await setSecurityRequired(false);
  assert.equal(await isSecurityRequired(), false);
});

test('꺼져 있으면 아무도 안 막힘, 봇은 켜져 있어도 안 막힘', async () => {
  assert.equal(await isSecurityLocked(USER), false);
  await setSecurityRequired(true);
  assert.equal(await isSecurityLocked(USER), true);
  assert.equal(await isSecurityLocked(BOT), false);
});

test('서약만으로는 안 풀리고, 수단 하나(메일 · OTP · 이 주소 패스키 중)만 있으면 풀림', async () => {
  await setSecurityRequired(true);
  assert.equal(await agreePledge(USER.id, SECURITY_PLEDGE.version, '1.2.3.4'), true);
  assert.equal((await securityState(USER.id)).pledged, true);
  assert.equal(await isSecurityLocked(USER, 'localhost'), true);

  db.prepare("UPDATE users SET work_email_verified = 'me@company.com' WHERE id = 101").run(); // 메일 인증
  assert.equal(await isSecurityLocked(USER, 'localhost'), false);
  db.prepare("UPDATE users SET work_email = 'new@company.com' WHERE id = 101").run(); // 메일이 바뀌면 다시 막힘
  assert.equal(await isSecurityLocked(USER, 'localhost'), true);

  db.prepare("UPDATE users SET otp_enabled_at = '2026-12-18 10:00:00' WHERE id = 101").run(); // OTP
  assert.equal(await isSecurityLocked(USER), false);
  db.prepare('UPDATE users SET otp_enabled_at = NULL WHERE id = 101').run();

  db.prepare("INSERT INTO passkeys (user_id, credential_id, public_key, name, rp_id) VALUES (101, 'c1', 'x', 'p', 'localhost')").run();
  assert.equal(await isSecurityLocked(USER, 'localhost'), false); // 이 주소의 패스키
  assert.equal(await isSecurityLocked(USER, 'teamtalk.example.dev'), true); // 다른 주소에서는 안 셈
  assert.equal(await isSecurityLocked(USER, null), true);
});

test('수단이 있어도 서약을 안 했으면 막힘, 서약 버전이 다르면 동의 거절', async () => {
  await setSecurityRequired(true);
  db.prepare("UPDATE users SET otp_enabled_at = '2026-12-18 10:00:00' WHERE id = 101").run();
  assert.equal(await isSecurityLocked(USER), true);
  assert.equal(await agreePledge(USER.id, '1999-01-01'), false);
  assert.equal(await agreePledge(USER.id, SECURITY_PLEDGE.version), true);
  assert.equal(await agreePledge(USER.id, SECURITY_PLEDGE.version), true); // 두 번 해도 한 줄
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_consents WHERE doc = 'security_pledge'").get().n, 1);
  assert.equal(await isSecurityLocked(USER), false);
});

test('관리자 미리 보기: 봇 빼고 몇 명이 막히는지', async () => {
  let p = await gatePreview('localhost');
  assert.deepEqual([p.total, p.ready, p.unready], [2, 0, 2]);
  await agreePledge(102, SECURITY_PLEDGE.version);
  db.prepare("UPDATE users SET otp_enabled_at = '2026-12-18 10:00:00' WHERE id = 102").run();
  p = await gatePreview('localhost');
  assert.deepEqual([p.total, p.ready, p.unready], [2, 1, 1]);
  assert.equal(p.readyIds.has(102), true);
});

test('막혀 있을 때 되는 요청은 설정 › 보안에 필요한 것만', () => {
  assert.equal(allowedWhileLocked('GET', '/api/auth/me'), true);
  assert.equal(allowedWhileLocked('POST', '/api/security/otp/setup'), true);
  assert.equal(allowedWhileLocked('POST', '/api/security/pledge'), true);
  assert.equal(allowedWhileLocked('PUT', '/api/users/me/password'), true);
  assert.equal(allowedWhileLocked('GET', '/api/rooms'), false);
  assert.equal(allowedWhileLocked('GET', '/api/admin/security-policy'), false);
  assert.equal(allowedWhileLocked('GET', '/api/users'), false);
  assert.equal(allowedWhileLocked('POST', '/api/auth/me'), false);
});
