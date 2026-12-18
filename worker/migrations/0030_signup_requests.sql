-- 가입 승인 (2026-12-18 포너)
--
-- 멀티 테넌시 뒤로 회사 코드만 알면 누구나 그 회사에 가입해 바로 들어갈 수 있었다 → 가입은 "요청"으로 받고 최종 관리자가 승인해야 계정이 생긴다.
--
-- 왜 users 에 상태 칸을 두지 않고 표를 따로 두나:
--   users 를 읽는 곳(채팅 상대 · 조직도 · 멘션 · 봇 · 결재선 · 관리자 목록 …)이 아주 많아서, 상태 칸을 두면 그 모든 곳에 "승인된 사람만" 조건을 붙여야 하고
--   하나라도 빠뜨리면 승인 전 사람이 회사 안에 보이게 된다. 따로 두면 승인 전에는 users 에 아예 없으니 빠뜨릴 곳이 없다.
--
-- 흐름: POST /api/auth/signup → 이 표에 한 줄 (토큰 안 줌)
--       → 최종 관리자가 관리자 › 사용자 › 가입 요청에서 승인 → users 로 옮기고(비밀번호 해시 · 연락처 · 약관 동의 그대로) 이 줄은 지움
--       → 거절하면 이 줄만 지움 (개인정보를 남기지 않음. 누가 언제 거절했는지는 admin_audit 에)
-- 새 회사의 첫 사람(최종 관리자)은 이 표를 거치지 않고 바로 만들어진다 (Realtime.bootstrapOwner)
CREATE TABLE signup_requests (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL,                       -- 가입 화면 규칙상 소문자 (users.username 과 같은 규칙)
  password_hash TEXT NOT NULL,                       -- 가입할 때 바로 해시 (원문 저장 금지). 승인하면 그대로 users 로
  nickname      TEXT NOT NULL,
  work_email    TEXT NULL,
  google_email  TEXT NULL,
  office_phone  TEXT NULL,
  mobile_phone  TEXT NULL,
  consents      TEXT NOT NULL,                       -- 약관 동의 JSON [{ doc, version, agreed }] → 승인할 때 user_consents 로 (동의 시각은 created_at)
  ip            TEXT NULL,                           -- 가입한 곳 (동의 기록 ip 와 같은 값)
  user_agent    TEXT NULL,                           -- 승인 화면에서 "어떤 기기로 가입했는지" 참고
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
-- 같은 아이디 · 같은 메일로 요청이 두 번 쌓이지 않게 (users 쪽과 겹치는지는 서버가 먼저 확인)
CREATE UNIQUE INDEX signup_requests_username_unique ON signup_requests (lower(username));
CREATE UNIQUE INDEX signup_requests_work_email_unique ON signup_requests (lower(work_email)) WHERE work_email IS NOT NULL;
CREATE UNIQUE INDEX signup_requests_google_email_unique ON signup_requests (lower(google_email)) WHERE google_email IS NOT NULL;
