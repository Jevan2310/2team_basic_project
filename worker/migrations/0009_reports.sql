-- 주간보고 (시연 데이터 → 실제 저장)
--   weekly_reports   한 사람 · 한 주(week = 그 주 월요일 'YYYY-MM-DD')에 하나. 한 일(done) · 다음 주 할 일(next) · 이슈(issue)
--                    status: 'draft' 임시 저장(나만 봄) → 'submitted' 제출 (같은 부서 사람 · 관리자가 봄)
--                    department: 쓸 때의 부서 (나중에 부서를 옮겨도 그 주 보고는 그 부서 현황에 남음)
--                    마감은 그 주 금요일 18:00 — submitted_at 이 그보다 늦으면 화면에 "늦게 냄", 그 주(일요일)가 지나서 냈으면 "사후 작성"
--                    checked_by · checked_at · feedback: 팀장(같은 부서 position='팀장')·관리자의 확인과 한 줄 의견
--                    확인 뒤 내용을 고치면 확인은 풀림 (의견은 남음)
--                    auto_submitted: 마감 전에 임시 저장해 둔 보고를 마감이 지나 자동으로 제출함 (submitted_at = 마감 시각)
--   report_reminders 부서·주마다 "안 낸 사람에게 다시 알리기"를 마지막으로 보낸 시각 (10분에 한 번)
-- id 는 AUTOINCREMENT: 채팅방의 보고 카드가 지운 번호의 새 보고를 열지 않게
CREATE TABLE weekly_reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week          TEXT NOT NULL,
  department    TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  done          TEXT NOT NULL DEFAULT '',
  next          TEXT NOT NULL DEFAULT '',
  issue         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  submitted_at  TEXT NULL,
  checked_by    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  checked_at    TEXT NULL,
  feedback      TEXT NOT NULL DEFAULT '',
  auto_submitted INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  UNIQUE (user_id, week)
);
CREATE INDEX idx_reports_dept_week ON weekly_reports (department, week);
CREATE INDEX idx_reports_week ON weekly_reports (week, status);

CREATE TABLE report_reminders (
  department  TEXT NOT NULL,
  week        TEXT NOT NULL,
  reminded_at TEXT NOT NULL,
  PRIMARY KEY (department, week)
);
