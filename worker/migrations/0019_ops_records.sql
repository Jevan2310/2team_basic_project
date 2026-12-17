-- 운영 대시보드 기록 (관리자 페이지 · 대시보드 탭, 2026-12-16)
--   지금은 표만 만든다. 실제로 기록을 남기는 코드(오류 처리 · 로그인 · 실시간 연결 · 예약 실행 · 신고 버튼)는 다음 단계
--   로컬 시험 데이터: (worker 폴더) npm run seed:ops
--   데이터 탭에서는 '운영' 묶음으로 보이고, 오래된 기록은 데이터 탭 '정리'로 지움 (admin.data.js CLEANUPS)

-- 1) 서버 오류 (처리 못 한 500 등) — 오류 문구는 서버 안에서만 (사용자에게는 '서버 오류가 났어요')
CREATE TABLE ops_errors (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  method      TEXT NOT NULL,
  path        TEXT NOT NULL,
  status      INTEGER NOT NULL DEFAULT 500,
  message     TEXT NOT NULL DEFAULT '',
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_ops_errors_at ON ops_errors (created_at);

-- 2) 로그인 실패 (아이디 · IP 별 반복을 보려고)
CREATE TABLE ops_login_failures (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  username    TEXT NOT NULL,
  ip          TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT 'wrong_password'   -- wrong_password / no_user / blocked
);
CREATE INDEX idx_ops_login_fail_at ON ops_login_failures (created_at);

-- 3) 실시간(채팅) 연결 끊김
CREATE TABLE ops_realtime_events (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  kind        TEXT NOT NULL CHECK (kind IN ('close', 'error')),
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  code        INTEGER NULL,                            -- WebSocket 닫힘 코드 (1000 정상 · 1006 비정상 …)
  reason      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ops_rt_at ON ops_realtime_events (created_at);

-- 4) 예약 실행 결과 (2시간마다: 구글 문서 맞추기 · 주간보고 마감 · 공문 기한 알림)
CREATE TABLE ops_job_runs (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  job         TEXT NOT NULL,                           -- google_sync / report_deadline / document_due
  state       TEXT NOT NULL CHECK (state IN ('ok', 'warn', 'critical')),
  detail      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ops_job_at ON ops_job_runs (job, created_at);

-- 5) 오류 신고 (사용자가 화면에서 '문제 신고')
CREATE TABLE ops_reports (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  user_name   TEXT NOT NULL,                           -- 보낸 당시 이름
  page        TEXT NOT NULL DEFAULT '',                -- 화면 이름 (드라이브 · 채팅 · 결재 …)
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  state       TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'doing', 'done')),
  handled_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  handled_at  TEXT NULL
);
CREATE INDEX idx_ops_reports_state ON ops_reports (state, id);

-- 6) 채팅에서 확인할 메시지 (금칙어에 걸림 · 사용자가 신고). 본문은 여기 복사하지 않고 message_id 로만
CREATE TABLE ops_chat_flags (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  message_id  INTEGER NULL REFERENCES messages(id) ON DELETE SET NULL,
  room_id     INTEGER NULL REFERENCES rooms(id) ON DELETE SET NULL,
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,   -- 메시지를 쓴 사람
  kind        TEXT NOT NULL CHECK (kind IN ('profanity', 'report')),
  reason      TEXT NOT NULL DEFAULT '',                -- 걸린 낱말 종류 · 신고 사유 (본문 아님)
  state       TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'done')),
  handled_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  handled_at  TEXT NULL
);
CREATE INDEX idx_ops_flags_state ON ops_chat_flags (state, id);
