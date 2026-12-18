-- 채팅 신고 · 금칙어 확인 결과 (2026-12-18) — 상태를 확인 전/처리 완료 두 가지에서 확인 중 + 확인 결과 세 가지로
--   state  new 확인 중 (아직 안 봄) · ok 정상 (문제 없음 · 오탐) · warn 주의 (가벼운 문제) · critical 경고 (심각 · 조치 필요)
--   관리자 대시보드 '확인하기' 창에서 셋 중 하나를 고르고 사유를 적으면 처리 끝 (handled_by · handled_at · review_note 기록)
--   대시보드에는 확인 중인 것만 보이고, 확인한 것은 데이터 탭에서 본다
--   SQLite 는 CHECK 를 고칠 수 없어서 표를 새로 만들어 옮긴다. 칸 · 색인은 그대로, 예전 'done'(처리 완료)은 'ok'(정상)로
CREATE TABLE ops_chat_flags_next (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  message_id  INTEGER NULL REFERENCES messages(id) ON DELETE SET NULL,
  room_id     INTEGER NULL REFERENCES rooms(id) ON DELETE SET NULL,
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,   -- 메시지를 쓴 사람
  kind        TEXT NOT NULL CHECK (kind IN ('profanity', 'report')),
  reason      TEXT NOT NULL DEFAULT '',                -- 걸린 낱말 · 신고 사유 (본문 아님)
  state       TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'ok', 'warn', 'critical')),
  handled_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  handled_at  TEXT NULL,
  reporter_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL, -- 신고한 사람 (0021)
  excerpt     TEXT NOT NULL DEFAULT '',                -- 신고한 때의 글 (0021)
  review_note TEXT NOT NULL DEFAULT ''                 -- 확인한 관리자가 적은 사유 (최대 200자)
);
INSERT INTO ops_chat_flags_next (id, created_at, message_id, room_id, user_id, kind, reason, state, handled_by, handled_at, reporter_id, excerpt)
  SELECT id, created_at, message_id, room_id, user_id, kind, reason, CASE state WHEN 'done' THEN 'ok' ELSE state END,
         handled_by, handled_at, reporter_id, excerpt
    FROM ops_chat_flags;
DROP TABLE ops_chat_flags;
ALTER TABLE ops_chat_flags_next RENAME TO ops_chat_flags;
CREATE INDEX idx_ops_flags_state ON ops_chat_flags (state, id);
CREATE UNIQUE INDEX idx_ops_flags_report ON ops_chat_flags (message_id, reporter_id) WHERE kind = 'report';
