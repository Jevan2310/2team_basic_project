// 멀티 테넌시 전 데이터(D1) → 첫 회사(TechUP) DB 로 한 번 옮기기 (2026-12-18)
// TechUP 객체가 처음 깰 때 tenant/cell.js 가 부른다. 다 옮기면 표시를 남겨 다시 하지 않음. D1 의 예전 데이터는 그대로 두어 백업이 된다.
//   - 회사 DB 에도 있는 표만, 양쪽에 다 있는 칸만 옮긴다 (D1 에 아직 안 넣은 마이그레이션이 있어도 됨 → 그 표는 회사 DB 의 기본값 그대로)
//   - 전문 검색 표(file_chunks_fts …)는 건너뜀 — file_chunks 를 넣을 때 트리거가 다시 채움
//   - 하나의 트랜잭션: 실패하면 아무것도 안 바뀌고, 다음에 깰 때 다시 시도
//   - 외래 키는 맨 끝(커밋할 때)에 한 번에 확인 (defer_foreign_keys) → 표 순서를 신경 쓰지 않아도 됨
const PAGE = 500;
const SKIP = /^(sqlite_|_cf_|d1_|_tenant_)|_fts($|_)/;

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;

// D1 은 BLOB 을 숫자 배열로 줌 → SQLite 에 넣을 수 있게 ArrayBuffer 로
const toValue = (v) => (Array.isArray(v) ? new Uint8Array(v).buffer : v);

async function d1Rows(d1, table, columns) {
  const cols = columns.map(quote).join(', ');
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const { results } = await d1.prepare(`SELECT ${cols} FROM ${quote(table)} ORDER BY rowid LIMIT ? OFFSET ?`).bind(PAGE, offset).all();
    out.push(...results);
    if (results.length < PAGE) return out;
  }
}

// d1: 예전 D1 바인딩, storage: 회사 객체의 ctx.storage → { tables, rows } (옮긴 표 수 · 줄 수)
export async function importLegacy(d1, storage) {
  const sql = storage.sql;
  const local = sql
    .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'")
    .toArray()
    .map((r) => r.name)
    .filter((n) => !SKIP.test(n));
  const remote = new Set(
    (await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((r) => r.name),
  );

  // 1) 먼저 D1 에서 다 읽는다 (트랜잭션 안에서는 기다릴 수 없어서)
  const plan = [];
  for (const table of local.filter((t) => remote.has(t))) {
    const mine = sql.exec(`PRAGMA table_info(${quote(table)})`).toArray().map((c) => c.name);
    const theirs = new Set((await d1.prepare(`PRAGMA table_info(${quote(table)})`).all()).results.map((c) => c.name));
    const columns = mine.filter((c) => theirs.has(c));
    if (!columns.length) continue;
    plan.push({ table, columns, rows: await d1Rows(d1, table, columns) });
  }

  // 2) 한 번에 바꾼다: 옮길 표를 모두 비운 뒤 채움 (마이그레이션이 넣은 기본 부서 · 봇 등은 D1 것으로 바뀜)
  let rows = 0;
  storage.transactionSync(() => {
    sql.exec('PRAGMA defer_foreign_keys = ON');
    for (const { table } of plan) sql.exec(`DELETE FROM ${quote(table)}`);
    for (const { table, columns, rows: list } of plan) {
      const text = `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
      for (const row of list) sql.exec(text, ...columns.map((c) => toValue(row[c])));
      rows += list.length;
    }
  });
  return { tables: plan.length, rows };
}
