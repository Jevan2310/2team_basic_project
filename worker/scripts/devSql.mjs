// 시험 데이터 스크립트(seed-*.mjs)가 회사 DB 에 SQL 을 넣는 곳 (멀티 테넌시, 2026-12-18)
// 예전에는 npx wrangler d1 execute 였는데, 회사 데이터가 이제 D1 이 아니라 회사 객체 안의 SQLite 라서
// npm run dev 로 켠 로컬 서버의 개발용 주소(/api/_dev/sql, DEV_SQL=1 일 때만)로 보낸다. 배포 서버에는 이 주소가 없음
//   COMPANY=acme npm run seed:users   → 다른 회사에 넣기 (기본 techup)
export const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
export const COMPANY = process.env.COMPANY ?? 'techup';
export const companyHeaders = { 'X-Company': COMPANY };

export async function runSql(sql) {
  if (process.env.REMOTE) throw new Error('멀티 테넌시 뒤로는 배포 DB 에 SQL 로 직접 넣을 수 없어요. (로컬 npm run dev 서버에만)');
  const res = await fetch(`${BASE}/api/_dev/sql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...companyHeaders },
    body: JSON.stringify({ sql }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`SQL 실패 (${res.status}): ${data.message ?? ''} — npm run dev 로 서버를 켰는지 확인해 주세요`);
  return data.rows;
}
