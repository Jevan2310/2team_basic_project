import { AsyncLocalStorage } from 'node:async_hooks';

// Worker 의 바인딩(DB·FILES·REALTIME)과 설정 값을 서비스 코드가 import 해서 쓰게 하는 곳 (Express 판 config.js·db.js 자리)
// 요청마다 runWith({ env, ctx }, …) 로 감싸면, 그 요청 안에서 getEnv()·waitUntil() 이 그 요청 것을 돌려준다.
// store: { env, ctx, realtime?, company? }
//   company: 지금 요청의 회사 { slug, name } (멀티 테넌시, 2026-12-18). 회사 객체(tenant/cell.js) 안에서만 있음
//   env.DB 는 그 회사의 DB, env.FILES 는 그 회사 폴더 (같은 코드가 회사마다 다른 DB 를 보게 됨)
const als = new AsyncLocalStorage();
// 요청 밖에서 쓸 값 — 테스트(setEnv)만. 예전에는 첫 요청의 env 를 기억해 두었지만,
// 회사 객체 여러 개가 한 isolate 를 같이 쓸 수 있어서 다른 회사 env 를 잘못 쓰지 않게 없앰 (2026-12-18)
let fallback = null;

export function runWith(store, fn) {
  return als.run(store, fn);
}

export function setEnv(env) {
  fallback = env;
}

// 지금 요청의 회사 { slug, name } (회사 객체 밖 · 테스트에서는 null)
export const getCompany = () => als.getStore()?.company ?? null;

// ── 모듈 전체에서 쓰는 기억 장소는 회사마다 따로 (멀티 테넌시 점검, 2026-12-18) ──
// 회사 객체 여러 개가 한 isolate 를 같이 쓸 수 있고, 회사마다 DB 가 달라 사람 · 방 번호가 겹친다 (새 회사는 봇 1번, 최종 관리자 2번).
// 그래서 const cache = new Map() 처럼 파일 맨 위에 두는 기억은 열쇠에 회사 코드를 꼭 붙인다 → 안 붙이면 A사 값을 B사가 씀
//   map.get(tenantKey(userId))           사람 · 방 번호 열쇠
//   const x = perCompany(초기값); x.get() / x.set(v) / x.clear()   "하나짜리 기억" (설정 값 · 봇 계정 등)
// 횟수 제한(lib/rateLimit.js createLimiter)은 안에서 자동으로 붙임
export const tenantKey = (key) => `${getCompany()?.slug ?? '-'}|${key}`;

export function perCompany(initial = null) {
  const map = new Map();
  return {
    get: () => (map.has(tenantKey('')) ? map.get(tenantKey('')) : initial),
    set: (value) => map.set(tenantKey(''), value),
    clear: () => map.clear(),
  };
}

export function getEnv() {
  const env = als.getStore()?.env ?? fallback;
  if (!env) throw new Error('env 가 아직 없어요 (runWith/setEnv 를 먼저 불러야 함)');
  return env;
}

export const getStore = () => als.getStore() ?? null;

// 응답을 보낸 뒤에도 끝까지 할 일 (실시간 알림 등). Workers 는 응답 뒤 남은 작업을 끊으므로 꼭 등록
export function waitUntil(promise) {
  const p = Promise.resolve(promise).catch((err) => console.error('[waitUntil]', err));
  const ctx = als.getStore()?.ctx;
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return p;
}

// 설정 값 (Express 판 config.js 와 같은 이름)
export const config = {
  get jwtSecret() {
    const s = getEnv().JWT_SECRET;
    if (!s || s.length < 16) throw new Error('JWT_SECRET(16자 이상)이 없어요. 로컬은 worker/.dev.vars, 배포는 wrangler secret put JWT_SECRET');
    return s;
  },
  get maxFileMb() {
    return Number(getEnv().MAX_FILE_MB ?? 50);
  },
  get bot() {
    const e = getEnv();
    const apiKey = e.ANTHROPIC_API_KEY || null;
    const wanted = String(e.BOT_PROVIDER || '').toLowerCase();
    // 쓸 AI: BOT_PROVIDER 로 고른 쪽이 준비돼 있을 때만 (gemma = AI 바인딩, claude = 키).
    // 안 고르면 AI 바인딩(Gemma) 먼저, 없으면 Claude 키. 둘 다 없으면 null → AI 없이 찾은 문서만
    // none: AI 끄기 — npm run dev:local (wrangler login 없이 --local 로 켤 때). --local 에서는 AI 바인딩이 "있는 것처럼" 보여도
    //       부르면 실패하므로, 이걸로 꺼야 봇이 오류 대신 "찾은 문서만" 으로 답함
    let provider = null;
    if (wanted === 'none') provider = null;
    else if (wanted === 'gemma') provider = e.AI ? 'gemma' : null;
    else if (wanted === 'claude') provider = apiKey ? 'claude' : null;
    else provider = e.AI ? 'gemma' : apiKey ? 'claude' : null;
    return {
      provider,
      apiKey,
      model: e.BOT_MODEL || 'claude-opus-5-5',
      effort: e.BOT_EFFORT || 'low',
      gemmaModel: e.GEMMA_MODEL || '@cf/google/gemma-4-26b-a4b-it',
      // Workers AI 무료는 하루 10,000 뉴런 (UTC 0시 초기화). 이만큼 쓰면 그날은 AI 기능을 끔 (bot/budget.js)
      dailyNeurons: Number(e.AI_DAILY_NEURONS ?? 9500),
    };
  },
  // OTP 비밀 값을 DB 에 잠가 둘 열쇠 (2026-12-18). 따로 안 정하면 JWT_SECRET 으로 (구글 tokenKey 와 같은 방식).
  // ※ 나중에 바꾸면 이미 켠 OTP 를 못 풀어서 모두 다시 등록해야 함
  get otpKey() {
    const e = getEnv();
    return e.OTP_ENC_KEY || config.jwtSecret;
  },
  // OTP 앱에 보이는 이름 ("TAVO: 내아이디")
  get otpIssuer() {
    return getEnv().OTP_ISSUER || 'TAVO';
  },
  get google() {
    const e = getEnv();
    return {
      clientId: e.GOOGLE_CLIENT_ID || null,
      clientSecret: e.GOOGLE_CLIENT_SECRET || null,
      redirectUri: e.GOOGLE_REDIRECT_URI || null, // 없으면 요청 주소로 정함 (google.routes.js)
      timeZone: e.GOOGLE_TIME_ZONE || 'Asia/Seoul',
      tokenKey: e.GOOGLE_TOKEN_KEY || e.JWT_SECRET,
    };
  },
};
