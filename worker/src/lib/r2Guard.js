import { pool } from './db.js';
import { getEnv } from '../env.js';

// R2 추가 요금 막기 (Workers·D1·Durable Object 는 무료 요금제라 한도를 넘으면 그냥 멈추지만, R2 는 넘은 만큼 청구된다)
// R2 무료 한도: 저장 10GB, 쓰기(Class A) 월 100만 번, 읽기 월 1,000만 번(Worker 하루 10만 요청 한도 때문에 넘을 수 없음)
// → R2 에 쓰기 전에 여기서 확인하고, 상한에 닿으면 올리기를 거절한다 (507: 저장 공간 부족)
//   - 저장: 드라이브 파일 합계(휴지통 포함) + 프로필 사진(한 장 최대 2MB 로 셈) + 이번에 올릴 크기 ≤ R2_MAX_GB (기본 9GB)
//   - 쓰기: 오늘(UTC) 쓴 횟수 < R2_MAX_WRITES_PER_DAY (기본 25,000 → 31일이어도 77.5만 번)

const AVATAR_BYTES = 2 * 1024 * 1024;

export const limits = () => {
  const e = getEnv();
  return {
    maxBytes: Number(e.R2_MAX_GB ?? 9) * 1024 ** 3,
    maxWritesPerDay: Number(e.R2_MAX_WRITES_PER_DAY ?? 25000),
  };
};

const full = (message) => Object.assign(new Error(message), { status: 507 });

// 쓰기 한 번 예약. 돌려준 뒤에 R2 에 쓴다 (실패해도 횟수는 그대로 → 안전한 쪽으로 셈)
export async function reserveR2Write(incomingBytes) {
  const { maxBytes, maxWritesPerDay } = limits();
  const [[used]] = await pool.query(
    `SELECT (SELECT COALESCE(SUM(size_bytes), 0) FROM files)
          + (SELECT COUNT(*) FROM users WHERE avatar_url IS NOT NULL) * ? AS bytes`,
    [AVATAR_BYTES],
  );
  if (Number(used.bytes) + Number(incomingBytes || 0) > maxBytes) {
    throw full('드라이브 저장 공간이 가득 찼어요. 휴지통을 비우거나 안 쓰는 파일을 지운 뒤 올려 주세요.');
  }
  const day = new Date().toISOString().slice(0, 10);
  const [[row]] = await pool.query(
    'INSERT INTO r2_usage (day, writes) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET writes = writes + 1 RETURNING writes',
    [day],
  );
  if (row.writes > maxWritesPerDay) throw full('오늘 올릴 수 있는 횟수를 다 썼어요. 내일 다시 올려 주세요.');
}
