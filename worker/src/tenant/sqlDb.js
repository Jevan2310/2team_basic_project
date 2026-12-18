// 회사 DB (Durable Object 안의 SQLite) 를 D1 과 같은 모양으로 쓰게 하는 어댑터 (멀티 테넌시, 2026-12-18)
// lib/db.js 는 getEnv().DB.prepare(sql).bind(...).all() / DB.batch([...]) 만 쓰므로, 이 두 가지만 D1 처럼 만들면
// 기능 코드(쿼리 420곳)는 하나도 안 고쳐도 된다.
//
// D1 과 다른 점 (2026-12-18 로컬 시험으로 확인)
//   - 실행은 동기(바로 끝남). 여기서는 Promise 로 감싸 D1 과 같게
//   - cursor.rowsWritten 은 인덱스에 쓴 것까지 세서 1줄을 넣어도 2 → 바뀐 줄 수는 SELECT changes() 로 따로 읽는다
//   - 외래 키 검사 · FTS5 · 트리거 · RETURNING · 중복 오류 문구는 D1 과 같음
export function sqlDb(storage) {
  const sql = storage.sql;

  function run(text, values) {
    const rows = sql.exec(text, ...values).toArray();
    const { c, id } = sql.exec('SELECT changes() AS c, last_insert_rowid() AS id').one();
    return { results: rows, success: true, meta: { changes: Number(c), last_row_id: Number(id), size_after: sql.databaseSize } };
  }

  function statement(text, values = []) {
    return {
      bind: (...v) => statement(text, v),
      all: async () => run(text, values),
      run: async () => run(text, values),
      first: async () => run(text, values).results[0] ?? null,
      _exec: () => run(text, values),
    };
  }

  return {
    prepare: (text) => statement(text),
    // D1 batch 처럼 하나라도 실패하면 모두 되돌림
    batch: async (stmts) => storage.transactionSync(() => stmts.map((s) => s._exec())),
  };
}
