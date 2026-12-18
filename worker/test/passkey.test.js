// 패스키: 실제 migrations 를 메모리 SQLite 에 넣고, 소프트웨어 인증 기기(P-256 키)로 등록 → 확인까지 그대로 돌린다
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers';
import { setEnv } from '../src/env.js';
import {
  rpFromRequest,
  listPasskeys,
  registrationOptions,
  verifyRegistration,
  authenticationOptions,
  verifyAuthentication,
  renamePasskey,
  deletePasskey,
  hasPasskey,
} from '../src/modules/security/passkey.service.js';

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

const USER = { id: 101, username: 'u101', nickname: '사람101' };
const RP = { origin: 'http://localhost:5173', rpID: 'localhost', rpName: 'TAVO' };
const b64u = (buf) => isoBase64URL.fromBuffer(new Uint8Array(buf));
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const u32 = (n) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

// WebCrypto ECDSA 서명(r||s 64바이트) → WebAuthn 이 쓰는 DER 모양
function derSig(raw) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i += 1;
    let v = b.slice(i);
    if (v[0] & 0x80) v = cat(new Uint8Array([0]), v);
    return cat(new Uint8Array([0x02, v.length]), v);
  };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat(new Uint8Array([0x30, body.length]), body);
}

// 소프트웨어 인증 기기 하나
async function makeAuthenticator() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const credId = crypto.getRandomValues(new Uint8Array(16));
  let counter = 0;
  const cose = new Map([
    [1, 2], // kty EC2
    [3, -7], // alg ES256
    [-1, 1], // crv P-256
    [-2, isoBase64URL.toBuffer(jwk.x)],
    [-3, isoBase64URL.toBuffer(jwk.y)],
  ]);
  const clientData = (type, challenge, origin) => enc(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64u(credId),
    async register(options, origin = RP.origin) {
      const cd = clientData('webauthn.create', options.challenge, origin);
      const authData = cat(await sha256(enc(options.rp.id)), new Uint8Array([0x45]), u32(counter), new Uint8Array(16), new Uint8Array([0, credId.length]), credId, isoCBOR.encode(cose));
      const attObj = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(cd), attestationObject: b64u(attObj), transports: ['internal'] } };
    },
    async sign(options, { origin = RP.origin, bump = 1 } = {}) {
      counter += bump;
      const cd = clientData('webauthn.get', options.challenge, origin);
      const authData = cat(await sha256(enc(options.rpId)), new Uint8Array([0x05]), u32(counter));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(authData, await sha256(cd))));
      return { id: b64u(credId), rawId: b64u(credId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(cd), authenticatorData: b64u(authData), signature: b64u(derSig(raw)) } };
    },
    setCounter: (n) => {
      counter = n;
    },
  };
}
const enc = (s) => new TextEncoder().encode(s);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname) VALUES (101, 'u101', 'x', '사람101')").run();
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare } });
});

async function register(name) {
  const a = await makeAuthenticator();
  const options = await registrationOptions(USER, RP);
  const passkey = await verifyRegistration(USER, RP, await a.register(options), name);
  return { a, passkey };
}

test('주소 정하기: 요청 주소 자신 · localhost 는 됨, 다른 주소는 막음, PASSKEY_ORIGINS 가 있으면 그것만', () => {
  const c = (url, origin) => ({ req: { url, header: (h) => (h === 'Origin' ? origin : undefined) } });
  assert.deepEqual(rpFromRequest(c('https://teamtalk.example.dev/api/x', 'https://teamtalk.example.dev')), { origin: 'https://teamtalk.example.dev', rpID: 'teamtalk.example.dev', rpName: 'TAVO' });
  assert.equal(rpFromRequest(c('http://127.0.0.1:8787/api/x', 'http://localhost:5173')).rpID, 'localhost');
  assert.throws(() => rpFromRequest(c('https://teamtalk.example.dev/api/x', 'https://evil.example')), /쓸 수 없어요/);
  setEnv({ JWT_SECRET: 'test-secret-0123456789', DB: { prepare }, PASSKEY_ORIGINS: 'https://a.example' });
  assert.throws(() => rpFromRequest(c('http://localhost:5173/api/x', 'http://localhost:5173')));
  assert.equal(rpFromRequest(c('https://a.example/api/x', 'https://a.example')).rpID, 'a.example');
});

test('등록: 공개 키 저장, 이름 · 주소 표시, 같은 응답은 두 번 못 씀', async () => {
  const a = await makeAuthenticator();
  const options = await registrationOptions(USER, RP);
  assert.equal(options.rp.id, 'localhost');
  const response = await a.register(options);
  const pk = await verifyRegistration(USER, RP, response, ' 맥미니 ');
  assert.equal(pk.name, '맥미니');
  assert.equal(pk.rpID, 'localhost');
  const row = db.prepare('SELECT credential_id, public_key FROM passkeys').get();
  assert.equal(row.credential_id, a.id);
  assert.ok(row.public_key.length > 50);
  await assert.rejects(verifyRegistration(USER, RP, response), /처음부터 다시/); // 도전 값은 한 번만
  assert.deepEqual((await listPasskeys(USER.id, 'localhost')).map((p) => [p.name, p.here]), [['맥미니', true]]);
  assert.equal((await listPasskeys(USER.id, 'teamtalk.example.dev'))[0].here, false);
  assert.equal(await hasPasskey(USER.id, 'localhost'), true);
});

test('등록: 다른 주소에서 만든 응답 · 시간 지난 도전 값은 거절', async () => {
  const a = await makeAuthenticator();
  const options = await registrationOptions(USER, RP);
  await assert.rejects(verifyRegistration(USER, RP, await a.register(options, 'https://evil.example')), /확인하지 못했어요/);
  const again = await registrationOptions(USER, RP);
  db.prepare("UPDATE passkey_challenges SET expires_at = datetime('now', '+9 hours', '-1 seconds')").run();
  await assert.rejects(verifyRegistration(USER, RP, await a.register(again)), /시간이 지났어요/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM passkeys').get().n, 0);
});

test('확인: 서명 통과 → 사용 횟수 · 마지막 사용 갱신, 같은 응답 두 번 · 횟수 되돌리기는 거절', async () => {
  const { a } = await register('폰');
  const opts = await authenticationOptions(USER.id, RP);
  assert.deepEqual(opts.allowCredentials.map((x) => x.id), [a.id]);
  const resp = await a.sign(opts);
  const ok = await verifyAuthentication(USER.id, RP, resp);
  assert.equal(ok.ok, true);
  assert.ok(ok.passkey.lastUsedAt);
  assert.equal(db.prepare('SELECT counter FROM passkeys').get().counter, 1);
  await assert.rejects(verifyAuthentication(USER.id, RP, resp), /처음부터 다시/);

  a.setCounter(5);
  await verifyAuthentication(USER.id, RP, await a.sign(await authenticationOptions(USER.id, RP)));
  a.setCounter(2); // 복제된 기기처럼 횟수가 줄어듦
  await assert.rejects(verifyAuthentication(USER.id, RP, await a.sign(await authenticationOptions(USER.id, RP))), /확인하지 못했어요/);
});

test('확인: 남의 키 · 등록 안 된 키 · 다른 주소는 거절', async () => {
  await register('내 것');
  const stranger = await makeAuthenticator();
  const opts = await authenticationOptions(USER.id, RP);
  await assert.rejects(verifyAuthentication(USER.id, RP, await stranger.sign(opts)), /등록되지 않은/);
  await assert.rejects(authenticationOptions(USER.id, { ...RP, rpID: 'teamtalk.example.dev', origin: 'https://teamtalk.example.dev' }), /등록된 패스키가 없어요/);
});

test('기기 인증용(device) 도전 값은 설정용과 따로', async () => {
  const { a } = await register('폰');
  const forSettings = await authenticationOptions(USER.id, RP, 'settings');
  const forDevice = await authenticationOptions(USER.id, RP, 'device');
  assert.equal((await verifyAuthentication(USER.id, RP, await a.sign(forDevice), 'device')).ok, true);
  assert.equal((await verifyAuthentication(USER.id, RP, await a.sign(forSettings), 'settings')).ok, true);
  await assert.rejects(authenticationOptions(USER.id, RP, 'register'), (e) => e.status === 400);
});

test('이름 바꾸기 · 지우기는 내 것만, 10개까지', async () => {
  const { passkey } = await register();
  assert.equal(passkey.name, '패스키 1');
  await renamePasskey(USER.id, passkey.id, '노트북');
  assert.equal((await listPasskeys(USER.id))[0].name, '노트북');
  await assert.rejects(renamePasskey(999, passkey.id, 'x'), (e) => e.status === 404);
  await assert.rejects(renamePasskey(USER.id, passkey.id, '  '), (e) => e.status === 400);
  await assert.rejects(deletePasskey(999, passkey.id), (e) => e.status === 404);
  await deletePasskey(USER.id, passkey.id);
  assert.equal((await listPasskeys(USER.id)).length, 0);
  for (let i = 0; i < 10; i += 1) db.prepare("INSERT INTO passkeys (user_id, credential_id, public_key, name, rp_id) VALUES (101, ?, 'x', 'p', 'localhost')").run(`c${i}`);
  await assert.rejects(registrationOptions(USER, RP), /10개까지/);
});
