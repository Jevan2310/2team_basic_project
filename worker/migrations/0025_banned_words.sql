-- 금칙어 목록 (2026-12-18) — 채팅 메시지에 금칙어가 있으면 보내기는 그대로 두고 ops_chat_flags(kind = 'profanity')에 기록만
--   기본 목록은 코드(worker/src/modules/messages/profanity.js DEFAULT_WORDS)에 있고, 이 표에는 관리자가 바꾼 것만 남긴다
--   off = 0  관리자가 더한 낱말 (기본 목록에 없는 것)
--   off = 1  기본 목록에서 관리자가 뺀 낱말
CREATE TABLE banned_words (
  word        TEXT PRIMARY KEY,                        -- 소문자, 앞뒤 공백 없음
  off         INTEGER NOT NULL DEFAULT 0 CHECK (off IN (0, 1)),
  created_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
