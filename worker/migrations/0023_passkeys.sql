-- 개인 보안 ③ 패스키 (2026-12-18, 설정 › 보안 › 패스키) — 표만 추가, 기존 데이터는 그대로
--
-- 웹 표준 WebAuthn: 휴대폰 · 노트북의 지문 · 얼굴 · 화면 잠금으로 확인. 서버에는 공개 키만 저장 (비밀 값 없음)
--   credential_id  기기가 만든 패스키 이름표 (base64url). 사람이 달라도 겹칠 수 없음
--   public_key     공개 키 (COSE, base64url) — 확인할 때 서명을 이걸로 검사
--   counter        기기가 알려 주는 사용 횟수 (복제된 패스키 막기 — 줄어들면 거절)
--   rp_id          만든 주소(도메인). 패스키는 주소에 묶여서, 다른 주소(로컬 ↔ 배포)에서는 못 씀
CREATE TABLE passkeys (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    TEXT NOT NULL,
  counter       INTEGER NOT NULL DEFAULT 0,
  transports    TEXT NULL,                 -- JSON 배열 (internal · hybrid · usb …)
  device_type   TEXT NULL,                 -- singleDevice / multiDevice(여러 기기에 동기화되는 패스키)
  backed_up     INTEGER NOT NULL DEFAULT 0,
  name          TEXT NOT NULL,
  rp_id         TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  last_used_at  TEXT NULL
);
CREATE INDEX idx_passkeys_user ON passkeys (user_id);

-- 한 번 쓰는 도전 값 (5분). 한 사람 · 한 용도에 하나 — 새로 만들면 덮어씀
--   register = 패스키 추가 / settings = 설정에서 "확인해 보기" / device = 새 기기 로그인 확인 (부팀장 기기 인증에서 씀)
CREATE TABLE passkey_challenges (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('register', 'settings', 'device')),
  challenge   TEXT NOT NULL,
  rp_id       TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, purpose)
);
