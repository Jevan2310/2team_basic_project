-- 개인 보안 ② 이메일 인증 (2026-12-18, 설정 › 이메일) — 칸 · 표만 추가, 기존 데이터는 그대로
--
-- 회사 메일 인증: 6자리 코드를 메일로 보내고(Gmail, 없으면 시연 모드) 맞히면 인증
--   work_email_verified     인증한 주소 (소문자). 지금 work_email 과 같을 때만 "인증됨"
--                           → 프로필에서 메일을 바꾸면 따로 지우지 않아도 자동으로 "인증 안 됨"
--   work_email_verified_at  인증한 시각
-- 구글 메일은 칸을 따로 두지 않는다: 구글 계정 연결(google_accounts.google_email, 구글 로그인으로 확인됨)과 같으면 인증된 것으로 본다
ALTER TABLE users ADD COLUMN work_email_verified TEXT NULL;
ALTER TABLE users ADD COLUMN work_email_verified_at TEXT NULL;

-- 보낸 코드 (해시만). 한 사람 · 한 용도에 하나 — 다시 보내면 덮어씀
--   purpose   settings = 설정에서 메일 인증 / device = 새 기기 로그인 확인 (부팀장 기기 인증에서 씀)
--   attempts  틀린 횟수 (5번이면 끝)
CREATE TABLE email_codes (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('settings', 'device')),
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE UNIQUE INDEX idx_email_codes_user_purpose ON email_codes (user_id, purpose);
