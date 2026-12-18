import { getEnv } from '../env.js';

// ── 플랫폼 공용 DB (멀티 테넌시, 2026-12-18) ──
// 회사 데이터는 회사마다 Durable Object 안의 SQLite 에 있고 (tenant/cell.js), 여기(D1)에는 회사 위에 있는 것만 둔다.
//   companies       회사 목록 (회사 코드 → 이름). 로그인 화면이 회사 코드를 확인할 때, 요청을 회사로 보낼 때
//   platform_usage  Cloudflare 계정 전체 한도로 세야 하는 사용량 (AI 뉴런, R2 쓰기 횟수) — 회사별로 세면 회사 수만큼 한도가 늘어나서
// 예전(멀티 테넌시 전) TechUP 데이터도 이 D1 에 그대로 남아 있다 → 첫 회사(TechUP) 객체가 처음 깰 때 가져감 (tenant/legacyImport.js), 그 뒤로는 백업
// 표는 migrations/ 가 아니라 여기서 만든다 (migrations/ 는 회사 DB 에 들어가는 파일이라서)

// 첫 회사: 멀티 테넌시 전부터 있던 데이터 · 파일의 주인
export const LEGACY = { slug: 'techup', name: 'TechUP' };

// 회사 코드: 영문 소문자로 시작, 소문자 · 숫자 · '-' 3~20자 (로그인 화면에서 입력, 슬랙의 워크스페이스 주소 같은 것)
export const SLUG_RULE = /^[a-z][a-z0-9-]{2,19}$/;
const RESERVED = new Set(['api', 'www', 'admin', 'platform', 'system', 'global', 'login', 'signup', 'new', 'settings', 'test', 'teamtalk', 'tavo']);

// 회사를 몇 개까지 만들 수 있나 (누구나 만들 수 있어서 무료 한도를 지키려고). R2 저장 상한은 이 수로 나눠 회사마다 같게 (lib/r2Guard.js)
export const maxCompanies = () => Number(getEnv().MAX_COMPANIES ?? 5);

export const platformDb = () => {
  const env = getEnv();
  return env.PLATFORM_DB ?? env.DB;
};

let ready = null; // 이 isolate 에서 표를 만들었는지
function ensureTables(db) {
  ready ??= db
    .batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS companies (
        slug        TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS platform_usage (
        day         TEXT PRIMARY KEY,
        r2_writes   INTEGER NOT NULL DEFAULT 0,
        ai_neurons  REAL NOT NULL DEFAULT 0
      )`),
      // 회사 밖에서 보내는 메일 코드 (새 회사 만들기의 최종 관리자 메일 인증, 회사 코드 찾기 메일 간격) — tenant/platformMail.js
      db.prepare(`CREATE TABLE IF NOT EXISTS platform_email_codes (
        email       TEXT NOT NULL,
        purpose     TEXT NOT NULL,
        code_hash   TEXT NULL,
        attempts    INTEGER NOT NULL DEFAULT 0,
        expires_at  INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (email, purpose)
      )`),
      db.prepare('INSERT OR IGNORE INTO companies (slug, name) VALUES (?, ?)').bind(LEGACY.slug, LEGACY.name),
    ])
    .catch((err) => {
      ready = null; // 다음 요청 때 다시
      throw err;
    });
  return ready;
}

export async function q(sql, ...values) {
  const db = platformDb();
  await ensureTables(db);
  return (await db.prepare(sql).bind(...values).all()).results;
}

// 회사 코드 → { slug, name } (요청마다 부르므로 잠깐 기억)
const cache = new Map();
const CACHE_MS = 30_000;
export async function findCompany(slug) {
  const key = String(slug ?? '').trim().toLowerCase();
  if (!SLUG_RULE.test(key)) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.company;
  const [row] = await q('SELECT slug, name FROM companies WHERE slug = ?', key);
  const company = row ? { slug: row.slug, name: row.name } : null;
  // "없음"은 기억하지 않는다: 배포에서는 isolate 가 여러 개라, 회사를 막 만든 직후 다른 isolate 가 예전 "없음"을 들고 있으면
  // 그 회사 요청이 404 → 화면이 회사를 지우고 로그아웃함
  if (company) cache.set(key, { company, at: Date.now() });
  return company;
}

export const listCompanies = () => q('SELECT slug, name, created_at AS createdAt FROM companies ORDER BY created_at');

// 로그인 화면의 회사 찾기 (2026-12-18): 이름 일부 또는 코드 앞부분 → 최대 5개 { slug, name }
// 누구나 볼 수 있다 (시연용 · 회사 최대 5개라 정함). 한 글자부터, % _ 는 글자 그대로 찾음
export async function searchCompanies(text) {
  const word = String(text ?? '').trim().toLowerCase().slice(0, 30);
  if (!word) return [];
  const like = word.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return q(
    `SELECT slug, name FROM companies
      WHERE lower(name) LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\'
      ORDER BY (slug = ?) DESC, (slug LIKE ? ESCAPE '\\') DESC, name
      LIMIT 5`,
    `%${like}%`,
    `${like}%`,
    word,
    `${like}%`,
  );
}

// 새 회사 자리 잡기 (회사 코드가 겹치면 null). 최종 관리자 만들기에 실패하면 removeCompany 로 되돌림
// 개수 확인과 넣기를 SQL 한 줄로 → 동시에 여러 개를 만들어도 최대 수를 넘지 않음
export async function claimCompany(slug, name) {
  const rows = await q(
    'INSERT INTO companies (slug, name) SELECT ?, ? WHERE (SELECT COUNT(*) FROM companies) < ? ON CONFLICT (slug) DO NOTHING RETURNING slug',
    slug,
    name,
    maxCompanies(),
  );
  cache.delete(slug);
  if (rows.length) return { company: { slug, name } };
  const [dup] = await q('SELECT 1 AS x FROM companies WHERE slug = ?', slug);
  return { error: dup ? '이미 쓰는 회사 코드예요.' : `회사는 ${maxCompanies()}개까지 만들 수 있어요. (시연용 무료 한도)` };
}

export async function removeCompany(slug) {
  if (slug === LEGACY.slug) return;
  await q('DELETE FROM companies WHERE slug = ?', slug);
  cache.delete(slug);
}

// 회사 코드 · 이름 확인 (오류 문구 또는 null)
export function companyInputError(slug, name) {
  if (!SLUG_RULE.test(String(slug ?? ''))) return '회사 코드는 영문 소문자로 시작하는 3~20자(소문자 · 숫자 · -)로 정해 주세요.';
  if (RESERVED.has(slug)) return '쓸 수 없는 회사 코드예요. 다른 코드를 정해 주세요.';
  const n = String(name ?? '').trim();
  if (n.length < 2 || n.length > 30) return '회사 이름은 2~30자로 적어 주세요.';
  return null;
}

// ── 계정 전체 사용량 (UTC 날짜별) ──
const today = () => new Date().toISOString().slice(0, 10);

// R2 쓰기 한 번 더하고 오늘 합계를 돌려줌
export async function addPlatformR2Write() {
  const [row] = await q(
    'INSERT INTO platform_usage (day, r2_writes) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET r2_writes = r2_writes + 1 RETURNING r2_writes',
    today(),
  );
  return Number(row.r2_writes);
}

export async function aiNeuronsToday() {
  const [row] = await q('SELECT ai_neurons FROM platform_usage WHERE day = ?', today());
  return Number(row?.ai_neurons ?? 0);
}

// 더하기는 SQL 안에서 (회사 객체 여러 개가 동시에 써도 빠지지 않게)
export async function addAiNeuronsToday(delta) {
  await q('INSERT INTO platform_usage (day, ai_neurons) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET ai_neurons = ai_neurons + excluded.ai_neurons', today(), delta);
}

// 적어도 이만큼 (한도를 다 쓴 것으로 표시할 때)
export async function raiseAiNeuronsToday(value) {
  await q('INSERT INTO platform_usage (day, ai_neurons) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET ai_neurons = MAX(ai_neurons, excluded.ai_neurons)', today(), value);
}

export function _resetPlatformCache() {
  ready = null;
  cache.clear();
}
