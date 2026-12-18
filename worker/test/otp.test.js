// 개인 OTP: 실제 migrations 를 메모리 SQLite 에 넣고 서비스 코드를 그대로 돌린다
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { base32Encode, base32Decode, codeAt, matchStep, stepAt, otpauthUri } from '../src/modules/security/totp.js';
import {
  otpStatus,
  startOtpSetup,
  enableOtp,
  verifyOtp,
  disableOtp,
  regenerateRecoveryCodes,
  isOtpEnabled,
  _resetOtpLimiter,
} from '../src/modules/security/otp.service.js';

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

const USER = { id: 101, username: 'u101' };

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname) VALUES (101, 'u101', 'x', '사람101')").run();
  setEnv({
    JWT_SECRET: 'test-secret-0123456789',
    DB: {
      prepare,
      batch: async (list) => {
        db.exec('BEGIN');
        try {
          const out = list.map((s) => s.now());
          db.exec('COMMIT');
          return out;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
  });
  _resetOtpLimiter(USER.id);
});

// ── 계산 ──
test('RFC 6238 시험 값과 같은 6자리', async () => {
  const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(await codeAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(await codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(await codeAt(secret, Math.floor(2000000000 / 30)), '279037');
});

test('Base32 왕복', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
});

test('앞뒤 30초까지는 받고, 이미 쓴 칸은 안 받음', async () => {
  const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
  const now = 1_700_000_000_000;
  const s = stepAt(now);
  assert.equal(await matchStep(secret, await codeAt(secret, s - 1), { now }), s - 1);
  assert.equal(await matchStep(secret, await codeAt(secret, s + 1), { now }), s + 1);
  assert.equal(await matchStep(secret, await codeAt(secret, s - 2), { now }), null);
  assert.equal(await matchStep(secret, await codeAt(secret, s), { now, afterStep: s }), null);
  assert.equal(await matchStep(secret, '12a456', { now }), null);
});

test('otpauth 주소 모양', () => {
  const uri = otpauthUri({ secret: 'ABC', account: 'u:1', issuer: 'TeamTalk' });
  assert.equal(uri, 'otpauth://totp/TeamTalk%3Au1?secret=ABC&issuer=TeamTalk&algorithm=SHA1&digits=6&period=30');
});

// ── 켜기 · 확인 · 끄기 ──
test('등록 → 켜기 → 복구 코드 10개, 비밀 값은 잠가서 저장', async () => {
  const { secret, uri } = await startOtpSetup(USER);
  assert.match(uri, /^otpauth:\/\/totp\/TAVO%3Au101\?secret=/);
  const stored = db.prepare('SELECT otp_secret, otp_enabled_at FROM users WHERE id = 101').get();
  assert.notEqual(stored.otp_secret, secret);
  assert.equal(stored.otp_enabled_at, null);
  assert.equal(await isOtpEnabled(USER.id), false);

  const { recoveryCodes } = await enableOtp(USER.id, await codeAt(secret, stepAt()));
  assert.equal(recoveryCodes.length, 10);
  assert.match(recoveryCodes[0], /^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
  const hashes = db.prepare('SELECT code_hash FROM otp_recovery_codes WHERE user_id = 101').all().map((r) => r.code_hash);
  assert.ok(!hashes.some((h) => recoveryCodes.some((c) => h.includes(c.replace('-', '')))));
  assert.deepEqual(await otpStatus(USER.id), { enabled: true, enabledAt: (await otpStatus(USER.id)).enabledAt, recoveryLeft: 10 });
  await assert.rejects(startOtpSetup(USER), /이미 켜져/);
});

test('켤 때 틀린 코드 → 400, 5번 틀리면 429', async () => {
  await startOtpSetup(USER);
  for (let i = 0; i < 5; i += 1) await assert.rejects(enableOtp(USER.id, '000000'), (e) => e.status === 400 || e.status === 429);
  await assert.rejects(enableOtp(USER.id, '000000'), (e) => e.status === 429);
});

test('같은 6자리는 두 번 못 씀, 다음 칸은 됨', async () => {
  const { secret } = await startOtpSetup(USER);
  const s = stepAt();
  await enableOtp(USER.id, await codeAt(secret, s));
  assert.equal((await verifyOtp(USER.id, await codeAt(secret, s))).ok, false); // 켤 때 쓴 코드
  assert.deepEqual(await verifyOtp(USER.id, await codeAt(secret, s + 1)), { ok: true, via: 'otp' });
  assert.equal((await verifyOtp(USER.id, await codeAt(secret, s + 1))).ok, false);
});

test('복구 코드는 한 번만, 대소문자 · 빈칸 상관없이', async () => {
  const { secret } = await startOtpSetup(USER);
  const { recoveryCodes } = await enableOtp(USER.id, await codeAt(secret, stepAt()));
  const loose = ` ${recoveryCodes[3].toLowerCase().replace('-', ' ')} `;
  assert.deepEqual(await verifyOtp(USER.id, loose), { ok: true, via: 'recovery', recoveryLeft: 9 });
  assert.equal((await verifyOtp(USER.id, recoveryCodes[3])).ok, false);
});

test('복구 코드 다시 만들면 예전 것은 무효', async () => {
  const { secret } = await startOtpSetup(USER);
  const first = (await enableOtp(USER.id, await codeAt(secret, stepAt()))).recoveryCodes;
  const second = (await regenerateRecoveryCodes(USER.id)).recoveryCodes;
  assert.equal((await verifyOtp(USER.id, first[0])).ok, false);
  assert.equal((await verifyOtp(USER.id, second[0])).ok, true);
});

test('끄면 비밀 값 · 복구 코드 모두 지움, 꺼진 사람은 확인 실패', async () => {
  const { secret } = await startOtpSetup(USER);
  const { recoveryCodes } = await enableOtp(USER.id, await codeAt(secret, stepAt()));
  await disableOtp(USER.id);
  assert.deepEqual(await otpStatus(USER.id), { enabled: false, enabledAt: null, recoveryLeft: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM otp_recovery_codes').get().n, 0);
  assert.equal((await verifyOtp(USER.id, recoveryCodes[0])).ok, false);
});

test('등록을 다시 시작하면 예전 QR 의 코드로는 못 켬', async () => {
  const first = await startOtpSetup(USER);
  await startOtpSetup(USER);
  await assert.rejects(enableOtp(USER.id, await codeAt(first.secret, stepAt())), (e) => e.status === 400);
});
