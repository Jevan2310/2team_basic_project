import { api } from './api.js';

// 화면 데이터 기억 + 미리 받기 (주간보고 · 공문 · 회의실 · 결재 목록이 같이 씀)
//   peek(token, path)          → 이 주소로 마지막에 받은 응답 (없으면 undefined). 화면을 다시 열면 이걸 바로 보여 주고 뒤에서 새로 받음
//   load(token, path, { share }) → 받아서 기억. share: 같은 주소를 받는 중이면 그 요청을 같이 기다림 (화면을 처음 열 때만 —
//                                 실시간 신호로 다시 받을 때는 신호 전에 시작된 요청을 같이 쓰면 옛 값일 수 있어서 따로 받음)
//   prefetch(token, path)      → 메뉴에 마우스를 올렸을 때 미리 받아 둠 (최근에 받았으면 건너뜀)
// 배포 환경은 요청 하나가 0.3~0.7초라, 다시 들어가는 화면은 기억한 것을 먼저 그리고 처음 가는 화면은 미리 받아 둔다
const MAX = 150; // 기억할 주소 수 (오래된 것부터 버림)
const PREFETCH_FRESH_MS = 20000;
const cache = new Map(); // key → { data, at }
const inflight = new Map(); // key → promise
const keyOf = (token, path) => `${token}|${path}`;

function remember(key, data) {
  cache.delete(key);
  cache.set(key, { data, at: Date.now() });
  if (cache.size > MAX) cache.delete(cache.keys().next().value);
}

export const peek = (token, path) => (token && path ? cache.get(keyOf(token, path))?.data : undefined);

export function load(token, path, { share = false } = {}) {
  const key = keyOf(token, path);
  if (share && inflight.has(key)) return inflight.get(key);
  const p = api(path, { token })
    .then((d) => {
      remember(key, d);
      return d;
    })
    .finally(() => {
      if (inflight.get(key) === p) inflight.delete(key);
    });
  inflight.set(key, p);
  return p;
}

export function prefetch(token, path) {
  if (!token || !path) return;
  const key = keyOf(token, path);
  const hit = cache.get(key);
  if (inflight.has(key) || (hit && Date.now() - hit.at < PREFETCH_FRESH_MS)) return;
  load(token, path).catch(() => {});
}

// 마우스를 올리고 잠깐(0.12초) 머무르면 fn — 목록을 훑고 지나갈 때마다 요청하지 않게
let hoverTimer = null;
export const hoverPrefetch = (fn) => ({
  onMouseEnter: () => {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(fn, 120);
  },
  onMouseLeave: () => clearTimeout(hoverTimer),
  onFocus: fn,
});
