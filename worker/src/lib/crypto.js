// 암호 도우미 (Node crypto·bcrypt 대신 Workers 기본 Web Crypto)

const enc = new TextEncoder();
export const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function randomHex(bytes) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

// 길이가 같은지 먼저 보고, 끝까지 다 비교 (앞에서 틀린 곳을 찾자마자 멈추면 시간 차이로 정보가 샘)
export function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ── 비밀번호: PBKDF2-SHA256 ── 저장 모양 'pbkdf2$반복$소금(b64)$해시(b64)'
// 반복 횟수: 무료 요금제 CPU 10ms 를 생각해 기본 60,000 (Workers 최대 100,000). 바꾸면 새로 만드는 해시부터 적용
export const PBKDF2_ITERATIONS = 60000;

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password, iterations = PBKDF2_ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPassword(password, stored) {
  const [kind, iter, salt, hash] = String(stored).split('$');
  if (kind !== 'pbkdf2' || !iter || !salt || !hash) return false;
  const actual = await pbkdf2(password, fromB64(salt), Number(iter));
  return sameBytes(actual, fromB64(hash));
}

// ── 잠그기: AES-256-GCM ── (구글 연결 정보·캘린더 주소를 DB 에 넣을 때). 모양 'iv.tag.내용' (b64, Node 판과 같은 모양)
async function aesKey(secret, label) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${label}:${secret}`));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function lockText(text, secret, label) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret, label), enc.encode(text)));
  const body = out.slice(0, out.length - 16);
  const tag = out.slice(out.length - 16);
  return [iv, tag, body].map(toB64).join('.');
}

export async function unlockText(value, secret, label) {
  try {
    const [iv, tag, body] = String(value).split('.').map(fromB64);
    const joined = new Uint8Array(body.length + tag.length);
    joined.set(body);
    joined.set(tag, body.length);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(secret, label), joined);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

// ── 서명: HMAC-SHA256 ── (내려받기 서명 주소)
export async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
