import { getEnv } from '../env.js';

// D1(SQLite) 을 MySQL 판 코드(mysql2 의 pool.query) 와 같은 모양으로 쓰게 하는 도우미.
// 서비스 코드는 SQL 문법만 SQLite 로 바꾸면 되고, 부르는 방법은 그대로:
//   const [rows] = await pool.query('SELECT … WHERE id IN (?)', [[1, 2, 3]]);   // 배열 → ?,?,?
//   const [r] = await pool.query('INSERT …', [...]);  r.insertId · r.affectedRows
//   await pool.query('INSERT INTO t (a, b) VALUES ?', [[[1, 2], [3, 4]]]);        // 여러 줄 한 번에
// 오류 코드도 MySQL 이름으로 붙여 준다: 중복 → ER_DUP_ENTRY, 없는 외래 키 → ER_NO_REFERENCED_ROW_2
//
// 다른 점: D1 은 "열어 두고 여러 번 쓰는" 트랜잭션이 없다 → withTx 는 순서대로 실행만 한다 (아래 설명).

// JSON 으로 저장하는 칸 (MySQL JSON 타입은 mysql2 가 객체로 바꿔 줬음 → 여기서 같게)
const JSON_COLUMNS = new Set(['metadata', 'detail']);

function expand(sql, params) {
  const out = [];
  let i = 0;
  const text = sql.replace(/\?/g, () => {
    const v = params[i++];
    if (Array.isArray(v)) {
      if (v.length && Array.isArray(v[0])) {
        // VALUES ? ← [[a,b],[c,d]]
        return v.map((row) => `(${row.map((x) => (out.push(x), '?')).join(', ')})`).join(', ');
      }
      if (!v.length) return 'NULL'; // IN (?) 에 빈 배열 → IN (NULL) = 아무것도 안 맞음
      return v.map((x) => (out.push(x), '?')).join(', ');
    }
    out.push(v);
    return '?';
  });
  return { text, values: out.map(toSql) };
}

function toSql(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return kstString(v);
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

// Date → 'YYYY-MM-DD HH:MM:SS' (한국 시간, DB 기본값과 같은 모양)
export function kstString(date = new Date()) {
  return new Date(date.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

// SQL 안에서 "지금" (MySQL NOW() 대신)
export const NOW = "datetime('now', '+9 hours')";

export function parseRow(row) {
  for (const key of Object.keys(row)) {
    if (JSON_COLUMNS.has(key) && typeof row[key] === 'string') {
      try {
        row[key] = JSON.parse(row[key]);
      } catch {
        // JSON 이 아니면 그대로
      }
    }
  }
  return row;
}

function mysqlCode(err) {
  const msg = String(err?.message ?? '');
  if (msg.includes('UNIQUE constraint failed') || msg.includes('PRIMARY KEY constraint failed')) return 'ER_DUP_ENTRY';
  if (msg.includes('FOREIGN KEY constraint failed')) return 'ER_NO_REFERENCED_ROW_2';
  return undefined;
}

const returnsRows = (sql) => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);

async function query(sql, params = []) {
  const { text, values } = expand(sql, params);
  let res;
  try {
    res = await getEnv().DB.prepare(text).bind(...values).all();
  } catch (err) {
    const code = mysqlCode(err);
    if (code) err.code = code;
    throw err;
  }
  if (returnsRows(text)) return [res.results.map(parseRow), res.meta];
  return [{ insertId: res.meta.last_row_id, affectedRows: res.meta.changes }, res.meta];
}

export const pool = { query };

// D1 은 쿼리 하나에 값(?) 100개까지 → 긴 id 목록은 IN_CHUNK 개씩 나눠 묻고 줄을 합친다 (한 번에 넣으면 "too many SQL variables" 500)
//   const rows = await queryIn('SELECT … WHERE user_id = ? AND notice_id IN (?)', ids, [userId]);
//   before: IN (?) 앞에 오는 값들. 결과 순서는 묶음 순서대로 (같은 id 의 줄은 한 묶음 안에 있음)
export const IN_CHUNK = 90;
export async function queryIn(sql, ids, before = []) {
  const out = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const [rows] = await query(sql, [...before, ids.slice(i, i + IN_CHUNK)]);
    out.push(...rows);
  }
  return out;
}

// 여러 쿼리를 한 번에 (D1 batch 는 하나라도 실패하면 모두 되돌림 = 진짜 트랜잭션)
// 앞 결과를 보고 다음 쿼리를 정해야 하는 경우에는 못 쓴다 → 그때는 withTx
export async function batch(list) {
  const db = getEnv().DB;
  const stmts = list.map(([sql, params = []]) => {
    const { text, values } = expand(sql, params);
    return db.prepare(text).bind(...values);
  });
  try {
    return await db.batch(stmts);
  } catch (err) {
    const code = mysqlCode(err);
    if (code) err.code = code;
    throw err;
  }
}

// MySQL 판 withTx·withLock 자리. D1 은 대화형 트랜잭션이 없어서 fn 안의 쿼리를 순서대로 실행만 한다.
// (한 DB 에 쓰기는 한 번에 하나씩 처리되므로 쿼리 하나하나는 안전. 여러 쿼리를 꼭 같이 되돌려야 하는 곳은 batch 로)
export async function withTx(fn) {
  return fn(pool);
}
export async function withLock(_name, fn) {
  return fn(pool);
}
