-- 로그인 기록 (2026-12-17, 관리자 페이지 '사용자' 탭 · '로그' 탭의 로그인) — 새 표 하나만 추가, 기존 표 · 데이터는 그대로
--   로그인에 성공할 때마다 한 줄. 그 로그인이 끝나면 ended_at · end_reason 을 채운다
--   session_id  users.session_id(0015)와 같은 값 — 지금 로그인인지, 왜 끝났는지 찾는 데 씀
--   end_reason  logout 로그아웃 버튼 · idle 1시간 동작 없음 · closed 브라우저를 닫음 · replaced 새로 로그인함 · forced 관리자가 로그아웃시킴
--   실패한 로그인은 ops_login_failures(0019)에. 둘 다 90일이 지나면 예약 실행이 지움 (admin.data.js AUTO_CLEANUPS)
CREATE TABLE login_logs (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  TEXT NOT NULL,
  ip          TEXT NOT NULL DEFAULT '',
  user_agent  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  ended_at    TEXT NULL,
  end_reason  TEXT NULL CHECK (end_reason IN ('logout', 'idle', 'closed', 'replaced', 'forced'))
);
CREATE INDEX idx_login_logs_user ON login_logs (user_id, id);
CREATE INDEX idx_login_logs_session ON login_logs (session_id);
CREATE INDEX idx_login_logs_at ON login_logs (created_at);
