// 패스키 (2026-12-18, 설정 › 보안 › 패스키) — 0023_passkeys.sql, 라이브러리 @simplewebauthn/server
//
// 추가: registrationOptions → (브라우저: navigator.credentials.create) → verifyRegistration → 공개 키 저장
// 확인: authenticationOptions → (브라우저: navigator.credentials.get) → verifyAuthentication → 사용 횟수 · 마지막 사용 갱신
//   - 도전 값(challenge)은 DB 에 5분, 한 번 쓰면 지움 (같은 응답을 두 번 못 씀)
//   - 패스키는 주소(rp_id)에 묶임: 로컬(localhost)에서 만든 것과 배포 사이트에서 만든 것은 서로 못 씀 → 목록에 표시
// 기기 인증(부팀장): authenticationOptions(userId, rp, 'device') → verifyAuthentication(userId, rp, response, 'device')
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { pool, NOW, kstString } from '../../lib/db.js';
import { getEnv } from '../../env.js';

export const MAX_PASSKEYS = 10;
const CHALLENGE_MINUTES = 5;
const PURPOSES = new Set(['register', 'settings', 'device']);

export class PasskeyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ── 주소(RP) ── 브라우저가 보낸 Origin 으로 정하되, 허락한 주소만
//   PASSKEY_ORIGINS (쉼표로 여러 개) 가 있으면 그것만. 없으면 요청 받은 주소 자신 + 로컬 개발(localhost)
//   rpID = 주소의 호스트 이름 (teamtalk.whdghks95.workers.dev / localhost)
export function rpFromRequest(c) {
  const self = new URL(c.req.url).origin;
  return rpFromOrigin(c.req.header('Origin') || self, self);
}

// 실시간 연결(Durable Object)처럼 Hono 요청이 없는 곳에서도 쓰게: 브라우저 Origin + 요청 받은 주소 → RP
export function rpFromOrigin(origin, self) {
  const e = getEnv();
  const allowed = String(e.PASSKEY_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ok = Boolean(origin) && (allowed.length ? allowed.includes(origin) : origin === self || /^http:\/\/localhost(:\d+)?$/.test(origin));
  if (!ok) throw new PasskeyError(400, '이 주소에서는 패스키를 쓸 수 없어요.');
  return { origin, rpID: new URL(origin).hostname, rpName: e.PASSKEY_RP_NAME || 'TAVO' };
}

const enc = new TextEncoder();
const webauthnUserId = (userId) => enc.encode(`tavo-user-${userId}`); // 기기에 저장되는 사용자 구분 값 (개인정보 아님)

async function saveChallenge(userId, purpose, challenge, rpID) {
  const expiresAt = kstString(new Date(Date.now() + CHALLENGE_MINUTES * 60 * 1000));
  await pool.query(
    `INSERT INTO passkey_challenges (user_id, purpose, challenge, rp_id, expires_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, purpose) DO UPDATE SET challenge = excluded.challenge, rp_id = excluded.rp_id, expires_at = excluded.expires_at`,
    [userId, purpose, challenge, rpID, expiresAt],
  );
}

// 꺼내면서 지움 (한 번만). 없거나 시간이 지났으면 오류
async function takeChallenge(userId, purpose, rpID) {
  const [rows] = await pool.query(
    'DELETE FROM passkey_challenges WHERE user_id = ? AND purpose = ? RETURNING challenge, rp_id AS rpID, expires_at AS expiresAt',
    [userId, purpose],
  );
  const row = rows[0];
  if (!row || row.rpID !== rpID) throw new PasskeyError(400, '처음부터 다시 해 주세요.');
  if (row.expiresAt < kstString()) throw new PasskeyError(400, '시간이 지났어요. 처음부터 다시 해 주세요.');
  return row.challenge;
}

const toRow = (r) => ({
  id: r.id,
  name: r.name,
  rpID: r.rp_id,
  deviceType: r.device_type,
  backedUp: Boolean(r.backed_up),
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
});

// ── 목록 ── 설정 화면용. here: 지금 주소에서 쓸 수 있는지
export async function listPasskeys(userId, rpID = null) {
  const [rows] = await pool.query('SELECT * FROM passkeys WHERE user_id = ? ORDER BY id', [userId]);
  return rows.map((r) => ({ ...toRow(r), here: rpID ? r.rp_id === rpID : null }));
}

// 이 주소에서 쓸 수 있는 패스키가 있는지 (기기 인증에서 "패스키로 확인" 을 보여 줄지)
export async function hasPasskey(userId, rpID) {
  const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ? AND rp_id = ?', [userId, rpID]);
  return Number(row.n) > 0;
}

// ── 추가 ①: 브라우저에 넘길 옵션 ──
export async function registrationOptions(user, rp) {
  const [mine] = await pool.query('SELECT credential_id, transports FROM passkeys WHERE user_id = ? AND rp_id = ?', [user.id, rp.rpID]);
  const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?', [user.id]);
  if (Number(count.n) >= MAX_PASSKEYS) throw new PasskeyError(409, `패스키는 ${MAX_PASSKEYS}개까지 등록할 수 있어요.`);
  const options = await generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: user.username,
    userDisplayName: user.nickname ?? user.username,
    userID: webauthnUserId(user.id),
    attestationType: 'none',
    // 이미 이 기기에 있는 패스키면 브라우저가 "이미 등록됨" 으로 막아 줌
    excludeCredentials: mine.map((m) => ({ id: m.credential_id, transports: m.transports ? JSON.parse(m.transports) : undefined })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  });
  await saveChallenge(user.id, 'register', options.challenge, rp.rpID);
  return options;
}

// ── 추가 ②: 브라우저가 돌려준 응답 확인 → 저장 ──
export async function verifyRegistration(user, rp, response, name) {
  const expectedChallenge = await takeChallenge(user.id, 'register', rp.rpID);
  let result;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: false,
    });
  } catch (err) {
    throw new PasskeyError(400, `패스키를 확인하지 못했어요. (${err.message})`);
  }
  if (!result.verified || !result.registrationInfo) throw new PasskeyError(400, '패스키를 확인하지 못했어요.');
  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
  const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?', [user.id]);
  const label = String(name ?? '').trim().slice(0, 40) || `패스키 ${Number(count.n) + 1}`;
  try {
    const [r] = await pool.query(
      'INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, device_type, backed_up, name, rp_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        user.id,
        credential.id,
        isoBase64URL.fromBuffer(credential.publicKey),
        credential.counter,
        credential.transports?.length ? JSON.stringify(credential.transports) : null,
        credentialDeviceType,
        credentialBackedUp,
        label,
        rp.rpID,
      ],
    );
    const [[row]] = await pool.query('SELECT * FROM passkeys WHERE id = ?', [r.insertId]);
    return toRow(row);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new PasskeyError(409, '이미 등록된 패스키예요.');
    throw err;
  }
}

// ── 확인 ①: 옵션 ── 이 주소의 내 패스키만 고를 수 있게
export async function authenticationOptions(userId, rp, purpose = 'settings') {
  if (!PURPOSES.has(purpose) || purpose === 'register') throw new PasskeyError(400, '잘못된 요청이에요.');
  const [mine] = await pool.query('SELECT credential_id, transports FROM passkeys WHERE user_id = ? AND rp_id = ?', [userId, rp.rpID]);
  if (!mine.length) throw new PasskeyError(409, '이 주소에 등록된 패스키가 없어요.');
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: mine.map((m) => ({ id: m.credential_id, transports: m.transports ? JSON.parse(m.transports) : undefined })),
    userVerification: 'preferred',
  });
  await saveChallenge(userId, purpose, options.challenge, rp.rpID);
  return options;
}

// ── 확인 ②: 응답 확인 ── 반환 { ok: true, passkey }
export async function verifyAuthentication(userId, rp, response, purpose = 'settings') {
  if (!PURPOSES.has(purpose) || purpose === 'register') throw new PasskeyError(400, '잘못된 요청이에요.');
  const expectedChallenge = await takeChallenge(userId, purpose, rp.rpID);
  const [[row]] = await pool.query('SELECT * FROM passkeys WHERE user_id = ? AND credential_id = ? AND rp_id = ?', [userId, String(response?.id ?? ''), rp.rpID]);
  if (!row) throw new PasskeyError(400, '등록되지 않은 패스키예요.');
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      credential: {
        id: row.credential_id,
        publicKey: isoBase64URL.toBuffer(row.public_key),
        counter: row.counter,
        transports: row.transports ? JSON.parse(row.transports) : undefined,
      },
      requireUserVerification: false,
    });
  } catch (err) {
    throw new PasskeyError(400, `패스키를 확인하지 못했어요. (${err.message})`);
  }
  if (!result.verified) throw new PasskeyError(400, '패스키를 확인하지 못했어요.');
  await pool.query(`UPDATE passkeys SET counter = ?, last_used_at = ${NOW} WHERE id = ?`, [result.authenticationInfo.newCounter, row.id]);
  const [[fresh]] = await pool.query('SELECT * FROM passkeys WHERE id = ?', [row.id]);
  return { ok: true, passkey: toRow(fresh) };
}

// ── 이름 바꾸기 · 지우기 ── 내 것만
export async function renamePasskey(userId, id, name) {
  const label = String(name ?? '').trim().slice(0, 40);
  if (!label) throw new PasskeyError(400, '이름을 넣어 주세요.');
  const [r] = await pool.query('UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ?', [label, id, userId]);
  if (!r.affectedRows) throw new PasskeyError(404, '없는 패스키예요.');
}

export async function deletePasskey(userId, id) {
  const [r] = await pool.query('DELETE FROM passkeys WHERE id = ? AND user_id = ?', [id, userId]);
  if (!r.affectedRows) throw new PasskeyError(404, '없는 패스키예요.');
}
