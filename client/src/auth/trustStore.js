import { companyKey } from '../lib/company.js';
// 기억된 브라우저의 "기억표" 보관 (2026-12-18, 로그인 2차 인증)
//
// 2차 인증을 통과하면 서버가 기억표(무작위 64글자)를 준다 — 이 기기가 인증된 기기 (2026-12-18: 체크 없이 항상, PC 1대 · 모바일 1대).
// 다음 로그인 때 이 값을 같이 보내면 2차 인증을 건너뛴다 (서버 worker/src/modules/auth/trust.service.js).
//
// localStorage 에 둔다: 로그아웃해도 · 브라우저를 껐다 켜도 남아 있어야 하니까.
// 한 브라우저를 여러 계정이 쓸 수도 있어서 아이디(소문자)별로 따로 저장 → { "test1": "ab12…", "test2": "…" }
// 기간(7일 안 씀 · 30일)은 서버가 판단한다. 서버가 "이미 풀렸어요"(touch valid: false)라고 하면 여기서도 지움
const KEY = 'tt.trust'; // 실제 열쇠는 회사마다 (companyKey — 회사가 달라도 아이디가 같을 수 있어서, 멀티 테넌시)
// 마지막으로 "아직 쓰는 중"을 알린 시각 (아이디별). 하루에 한 번쯤만 서버에 알리려고
const TOUCH_KEY = 'tt.trustTouched';

const idOf = (username) => String(username ?? '').trim().toLowerCase();

function readMap(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {}; // 깨진 값이면 없는 것으로
  }
}
function writeMap(key, map) {
  try {
    if (Object.keys(map).length) localStorage.setItem(key, JSON.stringify(map));
    else localStorage.removeItem(key);
  } catch {
    // 저장 공간이 막힌 브라우저(사생활 보호 모드 등) — 기억만 안 될 뿐 로그인은 그대로
  }
}

export function getTrust(username) {
  const t = readMap(companyKey(KEY))[idOf(username)];
  return typeof t === 'string' ? t : null;
}

export function setTrust(username, token) {
  const map = readMap(companyKey(KEY));
  map[idOf(username)] = token;
  writeMap(companyKey(KEY), map);
  markTouched(username); // 방금 서버에 만들었으니 오늘은 알릴 필요 없음
}

export function clearTrust(username) {
  for (const key of [companyKey(KEY), companyKey(TOUCH_KEY)]) {
    const map = readMap(key);
    delete map[idOf(username)];
    writeMap(key, map);
  }
}

// ── "아직 쓰는 중" 알림 간격 ──
export const TOUCH_EVERY_MS = 12 * 60 * 60 * 1000; // 12시간 (7일 시계에 비해 충분히 촘촘하고, DB 쓰기는 하루 두 번 정도)

export function touchDue(username) {
  const at = Number(readMap(companyKey(TOUCH_KEY))[idOf(username)]) || 0;
  return Date.now() - at >= TOUCH_EVERY_MS;
}

export function markTouched(username) {
  const map = readMap(companyKey(TOUCH_KEY));
  map[idOf(username)] = Date.now();
  writeMap(companyKey(TOUCH_KEY), map);
}

// ── 마지막으로 통과한 2차 인증 방법 (2026-12-18) ──
// 다음에 본인 확인 화면이 뜨면 그 방법 탭을 먼저 연다 (구글처럼). 아이디(소문자)별 → { "test1": "otp" }
// 그 방법을 나중에 해제했으면(서버가 준 methods 에 없으면) 기본 순서로 (TwoFactorStep)
// 어떤 방법을 썼는지는 비밀이 아니라서 브라우저에 그냥 둔다. 로그아웃해도 남음
const LAST_METHOD_KEY = 'tt.2faLast';

export function getLastMethod(username) {
  const m = readMap(companyKey(LAST_METHOD_KEY))[idOf(username)];
  return typeof m === 'string' ? m : null;
}

export function setLastMethod(username, method) {
  const map = readMap(companyKey(LAST_METHOD_KEY));
  map[idOf(username)] = method;
  writeMap(companyKey(LAST_METHOD_KEY), map);
}
