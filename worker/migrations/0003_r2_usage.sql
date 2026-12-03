-- R2 사용량 상한 (추가 요금 막기). 하루에 R2 에 쓴 횟수 (파일 올리기·편집 저장·프로필 사진)
-- R2 무료: 쓰기(Class A) 월 100만 번 → 하루 상한(R2_MAX_WRITES_PER_DAY)을 넘으면 올리기를 거절 (lib/r2Guard.js)
CREATE TABLE r2_usage (
  day     TEXT PRIMARY KEY,   -- 'YYYY-MM-DD' (UTC)
  writes  INTEGER NOT NULL DEFAULT 0
);
