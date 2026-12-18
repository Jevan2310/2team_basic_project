// 30초 6자리 코드 (TOTP, RFC 6238) — Google Authenticator · Microsoft Authenticator 등과 같은 계산.
// 라이브러리 없이 Workers 기본 Web Crypto(HMAC-SHA1)로 계산한다.
//
//   비밀 값(20바이트) + 지금 시각을 30초로 나눈 칸 번호 → HMAC-SHA1 → 6자리
//   앱과 서버가 같은 비밀 값을 갖고 있으니, 같은 30초 안이면 같은 6자리가 나온다.

export const PERIOD = 30; // 초
export const DIGITS = 6;
export const WINDOW = 1; // 앞뒤 1칸(±30초)까지 봐 준다 — 휴대폰 시계가 조금 어긋나도 되게

// ── Base32 (앱에 넣는 비밀 값 글자 모양: A~Z, 2~7) ──
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Base32 가 아닌 글자');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

// 새 비밀 값 (20바이트 = 160비트, RFC 4226 권장 길이) → Base32 글자 32자
export function newSecret() {
  return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

// 칸 번호 (지금 몇 번째 30초인지)
export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / PERIOD);

// 그 칸의 6자리
export async function codeAt(secret, step) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const offset = mac[mac.length - 1] & 15;
  const num = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(num % 10 ** DIGITS).padStart(DIGITS, '0');
}

// 넣은 6자리가 맞으면 그 칸 번호, 틀리면 null. 지금 칸 → 앞 칸 → 뒤 칸 순서로 본다
// afterStep: 이 칸 번호 이하는 이미 쓴 것으로 보고 받지 않음 (같은 코드 두 번 막기)
export async function matchStep(secret, code, { now = Date.now(), afterStep = null } = {}) {
  const clean = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const current = stepAt(now);
  for (const delta of [0, -1, 1].filter((d) => Math.abs(d) <= WINDOW)) {
    const step = current + delta;
    if (afterStep != null && step <= afterStep) continue;
    if ((await codeAt(secret, step)) === clean) return step;
  }
  return null;
}

// 앱에 등록하는 주소 (QR 안에 들어가는 글자). 이름에 ':' 가 들어가면 앱이 헷갈려서 뺀다
export function otpauthUri({ secret, account, issuer }) {
  const clean = (s) => String(s).replace(/:/g, '');
  const label = encodeURIComponent(`${clean(issuer)}:${clean(account)}`);
  const params = new URLSearchParams({ secret, issuer: clean(issuer), algorithm: 'SHA1', digits: String(DIGITS), period: String(PERIOD) });
  return `otpauth://totp/${label}?${params}`;
}
