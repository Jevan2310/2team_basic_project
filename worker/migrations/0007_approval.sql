-- 전자결재 (결재 화면을 서버에 저장 · 권한 검사 · 알림). 서비스: src/modules/approval/
-- 결정 내용: 2026-12-07 전자결재 D1 점검표
-- 시각은 다른 표와 같이 한국 시간 글자 (datetime('now', '+9 hours'))

-- 1) 직책: 결재선 자동 채움(내 팀장)과 전결(팀장)에 필요. 사원 · 팀장 두 가지만 (점검표 d2)
--    가입 · 프로필에서 고르는 화면은 보류 (d1) → 테스트 계정은 seed 스크립트로, 나중엔 관리자가 지정
--    비어 있으면 사원으로 본다
ALTER TABLE users ADD COLUMN position TEXT NULL CHECK (position IN ('사원', '팀장'));

-- 2) 결재 문서
CREATE TABLE approval_docs (
  id            INTEGER PRIMARY KEY,
  doc_no        TEXT NOT NULL UNIQUE,                       -- 화면 · 카드에 보이는 번호 'A-20261207-001'
  form          TEXT NOT NULL,                              -- 양식 키 (vacation, purchase …) — 양식 정의는 화면 코드(approval.js)
  title         TEXT NOT NULL,
  drafter_id    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  drafter_name  TEXT NOT NULL,                              -- 기안 당시 이름 · 부서 · 직책 (나중에 바뀌어도 문서는 그대로)
  drafter_dept  TEXT NULL,
  drafter_title TEXT NULL,
  form_values   TEXT NOT NULL DEFAULT '{}',                 -- 양식 입력값 JSON
  status        TEXT NOT NULL DEFAULT '임시'
                CHECK (status IN ('임시', '진행', '승인', '반려', '회수')),
  final         TEXT NULL CHECK (final IN ('최종 승인', '전결')),  -- 승인일 때만
  current_step  INTEGER NOT NULL DEFAULT 0,                 -- 지금 결재할 approval_lines.step (진행 중일 때)
  room_id       INTEGER NULL REFERENCES rooms(id) ON DELETE SET NULL,  -- 결재 요청 카드를 보낸 방
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  submitted_at  TEXT NULL,
  completed_at  TEXT NULL,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_appr_drafter ON approval_docs (drafter_id, status);
CREATE INDEX idx_appr_status ON approval_docs (status, updated_at);

-- 3) 결재선 (1차, 2차 …) — 상신할 때 정해지고, 그 뒤엔 바뀌지 않음
CREATE TABLE approval_lines (
  doc_id      INTEGER NOT NULL REFERENCES approval_docs(id) ON DELETE CASCADE,
  step        INTEGER NOT NULL,                             -- 1부터
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  user_name   TEXT NOT NULL,                                -- 지정 당시 이름 · 부서 · 직책
  user_dept   TEXT NULL,
  user_title  TEXT NULL,
  PRIMARY KEY (doc_id, step)
);
CREATE INDEX idx_appr_line_user ON approval_lines (user_id, doc_id);   -- "내 결재 대기" · "관련 문서" 찾기

-- 4) 처리 이력 (누가 언제 무엇을) — 결재선 칸마다 결과 · 서명은 여기서 계산
CREATE TABLE approval_history (
  id          INTEGER PRIMARY KEY,
  doc_id      INTEGER NOT NULL REFERENCES approval_docs(id) ON DELETE CASCADE,
  step        INTEGER NOT NULL DEFAULT 0,                   -- 0 = 기안자
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  user_name   TEXT NOT NULL,
  user_title  TEXT NULL,
  action      TEXT NOT NULL
              CHECK (action IN ('상신', '재상신', '승인', '최종 승인', '전결', '반려', '회수')),
  comment     TEXT NOT NULL DEFAULT '',
  signature   TEXT NULL,                                    -- 처리 당시 서명 이미지를 복사 (나중에 서명 바꿔도 문서엔 그대로)
  rule_id     INTEGER NULL,                                 -- 전결일 때 쓴 규칙
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_appr_hist_doc ON approval_history (doc_id, id);

-- 5) 사람마다 저장해 둔 서명 (투명 PNG data URL, 수십 KB)
CREATE TABLE user_signatures (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  image       TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

-- 6) 전결 규칙 (코드 → 표로 옮겨서 관리자가 바꿀 수 있게)
--    지금 규칙: 모든 부서(경영지원 · 인사 · 기획 · 개발 · 디자인 · 영업)의 팀장은 양식 · 금액 상관없이 전결 (점검표 d3 · d4)
CREATE TABLE approval_rules (
  id          INTEGER PRIMARY KEY,
  label       TEXT NOT NULL,
  forms       TEXT NOT NULL DEFAULT '["*"]',                -- 양식 키 JSON 배열, "*" = 모든 양식
  max_amount  INTEGER NULL,                                 -- 원, NULL = 한도 없음
  department  TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE CASCADE,  -- NULL = 모든 부서
  position    TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1
);
INSERT INTO approval_rules (label, forms, max_amount, department, position)
VALUES ('팀장 전결 (모든 부서 · 모든 양식 · 금액 상관없음)', '["*"]', NULL, NULL, '팀장');
