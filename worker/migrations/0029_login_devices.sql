-- 중복 로그인 허용 + 로그인된 기기 관리 (2026-12-18, 설정 › 보안 › 로그인된 기기) — login_logs(0020) 를 다시 만들어 칸 하나 · 끝난 이유 하나 추가
--
-- 0015 의 "한 사람은 한 곳에서만 로그인"(users.session_id 하나)을 바꾼다 → 한 계정 PC 1대 · 모바일 1대:
--   이제 login_logs 의 "끝나지 않은 줄"(ended_at IS NULL) 하나하나가 살아 있는 로그인(기기 · 브라우저) 하나.
--   토큰의 sid 와 같은 줄이 열려 있으면 그 토큰은 유효 (auth.service findAuthUser). 같은 종류로 새로 로그인하면 예전 줄은 replaced 로 닫힘
--   users.session_id 는 "가장 최근 로그인"으로만 남김 (봇이 그 사람 대신 내부 API 를 부를 때, 0020 전 로그인 받아 주기)
--   last_seen_at   그 로그인으로 마지막으로 서버를 쓴 시각 (requireAuth 가 5분에 한 번쯤 갱신) — 설정 화면의 "마지막 활동"
--   end_reason     + revoked: 본인이 다른 기기에서 이 로그인을 끝냄 (설정 › 보안 › 기기 관리)
--   trusted_id     이 로그인이 어느 기억된 브라우저(0027)로 들어왔는지 / 들어오면서 기억했는지 → 기기 관리에서 같은 기기를 한 줄로 묶음
-- 표를 다시 만드는 이유: SQLite 는 CHECK 를 고칠 수 없어서. 기존 기록은 그대로 옮김 (last_seen_at 은 로그인 시각으로 시작)
CREATE TABLE login_logs_next (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id    TEXT NOT NULL,
  ip            TEXT NOT NULL DEFAULT '',
  user_agent    TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  last_seen_at  TEXT NULL,
  trusted_id    INTEGER NULL,   -- trusted_browsers.id (지워져도 그대로 두고 화면에서 짝이 없으면 무시)
  ended_at      TEXT NULL,
  end_reason    TEXT NULL CHECK (end_reason IN ('logout', 'idle', 'closed', 'replaced', 'forced', 'revoked'))
);
INSERT INTO login_logs_next (id, user_id, session_id, ip, user_agent, created_at, last_seen_at, ended_at, end_reason)
  SELECT id, user_id, session_id, ip, user_agent, created_at, created_at, ended_at, end_reason FROM login_logs;
DROP TABLE login_logs;
ALTER TABLE login_logs_next RENAME TO login_logs;
CREATE INDEX idx_login_logs_user ON login_logs (user_id, id);
CREATE INDEX idx_login_logs_session ON login_logs (session_id);
CREATE INDEX idx_login_logs_at ON login_logs (created_at);
