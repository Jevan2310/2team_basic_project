-- 계정 찾기 · 메일 중복 막기 (2026-12-09 포너)
--
-- ① 회사 메일·구글 메일 중복 금지
--    대소문자만 다른 주소도 같은 주소로 본다 (lower). 비어 있는(NULL) 사람끼리는 겹쳐도 된다 (부분 인덱스).
--    서버는 저장 전에 먼저 찾아서 "이미 쓰는 회사 메일이에요." 로 알려 주고, 이 인덱스는 동시에 두 명이 가입하는 경우를 막는 마지막 안전장치.
--    ※ 이미 겹치는 메일이 DB 에 있으면 이 마이그레이션이 실패한다 → 배포 DB 에 넣기 전에 겹치는 주소를 먼저 정리할 것:
--      SELECT lower(work_email), COUNT(*) FROM users WHERE work_email IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1;
--      SELECT lower(google_email), COUNT(*) FROM users WHERE google_email IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX users_work_email_unique ON users (lower(work_email)) WHERE work_email IS NOT NULL;
CREATE UNIQUE INDEX users_google_email_unique ON users (lower(google_email)) WHERE google_email IS NOT NULL;

-- ② 임시 비밀번호로 들어온 사람은 새 비밀번호를 정하기 전까지 다른 화면을 못 쓰게 (1 = 바꿔야 함)
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;

-- ③ 비밀번호 찾기 요청 (메일을 보낼 수단이 없어서, 관리자가 보고 임시 비밀번호를 만들어 직접 전해 준다)
--    resolved_at 이 비어 있으면 아직 처리 안 한 요청. 한 사람당 처리 안 한 요청은 하나만 (다시 요청하면 시각만 새로)
CREATE TABLE password_reset_requests (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  resolved_at  TEXT NULL,
  resolved_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX password_reset_open_unique ON password_reset_requests (user_id) WHERE resolved_at IS NULL;
