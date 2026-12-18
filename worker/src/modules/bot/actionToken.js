import { SignJWT, jwtVerify } from 'jose';
import { config, getCompany } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';

// 봇이 화면에 건네는 "서명된 표" (DB 없이 확인 대기·공유를 처리하려고)
//   bot-action: 확인 카드 → 사람이 [실행]을 누르면 그 표로 작업 실행 (누가·어느 방·어느 도구·어떤 값)
//   bot-share : 나만 보는 봇 답 → [방에 공유]를 누르면 그 내용 그대로 방에 저장 (화면이 내용을 바꿔 보낼 수 없게)
// 로그인 표와 같은 열쇠지만 audience 가 달라서 서로 대신 쓸 수 없다 (로그인 표에는 audience 가 없고, 이 표에는 sub 가 없음)
const key = () => new TextEncoder().encode(config.jwtSecret);

export function signPayload(payload, audience, expires) {
  // cid: 회사 코드 (멀티 테넌시, 2026-12-18) — 다른 회사에서는 이 표를 쓸 수 없게
  return new SignJWT({ p: payload, cid: getCompany()?.slug ?? null }).setProtectedHeader({ alg: 'HS256' }).setAudience(audience).setJti(randomHex(8)).setIssuedAt().setExpirationTime(expires).sign(key());
}

// 위조·만료·다른 용도면 null
export async function verifyPayload(token, audience) {
  try {
    const { payload } = await jwtVerify(String(token ?? ''), key(), { algorithms: ['HS256'], audience });
    if ((payload.cid ?? null) !== (getCompany()?.slug ?? null)) return null; // 다른 회사에서 만든 표
    return payload.p && typeof payload.p === 'object' ? { ...payload.p, jti: payload.jti, exp: payload.exp } : null;
  } catch {
    return null;
  }
}

// 한 번만 쓰기: 같은 표로 두 번 실행되지 않게 (실시간 객체 하나의 메모리. 표가 만료되면 기록도 지움)
const used = new Map(); // jti → 만료 시각(ms)
export function useOnce({ jti, exp }) {
  const now = Date.now();
  for (const [k, until] of used) if (until <= now) used.delete(k);
  if (!jti || used.has(jti)) return false;
  used.set(jti, (exp ?? 0) * 1000 || now + 3600_000);
  return true;
}
