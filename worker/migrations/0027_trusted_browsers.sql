-- 로그인 2차 인증 · 기억된 브라우저 (2026-12-18, 부팀장 기기 인증) — 표만 추가, 기존 데이터는 그대로
--
-- 로그인할 때 비밀번호가 맞아도, 본인 확인 수단(인증된 회사 메일 · OTP · 패스키)을 하나라도 등록한 사람은
-- 그중 하나로 한 번 더 확인한다. 확인 화면에서 "이 브라우저 기억하기"를 체크하면 여기에 한 줄이 생기고,
-- 그 브라우저에서는 한동안 2차 인증을 건너뛴다.
--
-- 기간 규칙 (로그인 유지와 같음):
--   - 7일 동안 그 브라우저로 TAVO 를 안 쓰면 풀림   → last_used_at 이 7일보다 오래되면 무효
--   - 계속 써도 30일이 지나면 다시 확인               → expires_at (만든 시각 + 30일)
--   last_used_at 은 그 브라우저로 로그인할 때, 그리고 화면을 쓰는 동안 하루에 한 번쯤 갱신 (POST /api/auth/trust/touch)
--
-- 브라우저에는 무작위 값(기억표)을 주고, 여기에는 그 값의 HMAC 해시만 저장한다
--   → DB 가 새어도 해시로는 2차 인증을 건너뛸 수 없음
-- 한 사람 최대 5개. 넘으면 가장 오래 안 쓴 것부터 지움 (trust.service.js)
-- 비밀번호를 바꾸거나 관리자가 임시 비밀번호를 주면 그 사람 것은 전부 지움 (비밀번호를 도둑맞았을 때 대비)
CREATE TABLE trusted_browsers (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  user_agent    TEXT NOT NULL DEFAULT '',   -- 기억할 때의 브라우저 (목록에 "Chrome · Windows" 로 보여 줌)
  ip            TEXT NOT NULL DEFAULT '',   -- 기억할 때의 IP (참고용)
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  last_used_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  expires_at    TEXT NOT NULL
);
CREATE INDEX idx_trusted_browsers_user ON trusted_browsers (user_id);
