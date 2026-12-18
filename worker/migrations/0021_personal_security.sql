-- 개인 보안 ① OTP (2026-12-18, 설정 › 보안) — 칸 · 표만 추가, 기존 데이터는 그대로
--
-- Google Authenticator 같은 앱에 등록하는 30초 6자리 코드 (TOTP, RFC 6238)
--   otp_secret      잠근(AES-GCM) 비밀 값. [켜기]를 누르면 여기에 만들어 두고, 앱의 6자리가 맞으면 otp_enabled_at 을 채워 켠다
--                   → otp_secret 이 있어도 otp_enabled_at 이 NULL 이면 "등록 중"(꺼짐)
--   otp_enabled_at  켠 시각 (NULL = 꺼짐)
--   otp_last_step   마지막으로 통과한 30초 칸 번호 → 같은 6자리를 두 번 못 씀 (엿보고 바로 따라 넣기 막기)
ALTER TABLE users ADD COLUMN otp_secret TEXT NULL;
ALTER TABLE users ADD COLUMN otp_enabled_at TEXT NULL;
ALTER TABLE users ADD COLUMN otp_last_step INTEGER NULL;

-- 복구 코드: 휴대폰을 잃었을 때 6자리 대신 한 번씩 쓰는 코드. 켤 때 10개를 한 번만 보여 주고, 여기는 해시만 저장
CREATE TABLE otp_recovery_codes (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  used_at     TEXT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_otp_recovery_user ON otp_recovery_codes (user_id);
