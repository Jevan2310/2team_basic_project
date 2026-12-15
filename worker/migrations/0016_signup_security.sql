-- 회원가입 보안 (2026-12-15)
--
-- ① 마지막으로 비밀번호를 바꾼 시각 (KST 글자, 다른 시각 칸과 같은 모양)
--    NULL = 가입한 뒤 아직 안 바꿈 → 90일 알림은 created_at(가입일) 기준으로 센다 (COALESCE).
--    그래서 기존 사용자 · 새 가입자 모두 채워 넣을 필요가 없다. 비밀번호 변경(PUT /api/users/me/password)이 성공하면 지금 시각으로.
ALTER TABLE users ADD COLUMN password_changed_at TEXT NULL;

-- ② 가입 동의 기록 (항목마다 한 줄). 약관 버전이 바뀌어 다시 동의하면 새 줄이 생긴다
--    doc    'terms' 이용약관 · 'privacy' 개인정보 수집·이용 (shared/legal.js 의 CONSENT_ITEMS)
--    agreed 1 동의 / 0 동의 안 함 (나중에 선택 항목이 생길 때를 위해 칸을 둠 — 필수 항목은 늘 1)
--    ip     동의한 곳 (CF-Connecting-IP). 개인정보처리방침에 수집 항목으로 적혀 있음
--    기존 사용자 기록은 넣지 않는다 (팀 결정 C: 새 가입자부터 기록)
CREATE TABLE user_consents (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc        TEXT NOT NULL,
  version    TEXT NOT NULL,
  agreed     INTEGER NOT NULL,
  agreed_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  ip         TEXT NULL
);
CREATE UNIQUE INDEX user_consents_unique ON user_consents (user_id, doc, version);
