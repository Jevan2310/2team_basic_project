-- 공문 (시연 데이터 → 실제 저장): 외부 기관·협력사와 주고받는 공식 문서 대장
--   official_docs          공문 한 건. dir: 'in' 수신 / 'out' 발신
--                          doc_no: 우리 쪽 문서번호 '수신-2026-001' · '발신-2026-001' (해마다 1번부터, 서버가 매김)
--                          org: 상대 기관 (수신 = 보낸 곳, 발신 = 받는 곳), org_ref: 상대 쪽 문서번호 (수신 공문의 원래 번호)
--                          doc_date: 공문 일자 (수신 = 받은 날, 발신 = 시행일)
--                          status: 수신 '접수' → '검토중' → '처리완료' / 발신 '작성중' → '발송완료'
--                                  '철회' = 단계 밖의 끝 상태 (수신: 보낸 곳이 철회 / 발신: 발송한 공문을 거둬들임, 사유는 기록에)
--                          department · assignee_id: 담당 부서 · 담당자 (배정하면 알림), due_date: 회신 기한 (수신)
--                          reply_to: 이 발신 공문이 회신하는 수신 공문 → 원문 · 회신이 한 묶음으로 보임
--                          cc · signer: 발신 공문의 참조 · 발신 명의 (공문 서식 PDF 에 들어감)
--                          due_reminded: 기한 하루 전 · 당일 알림을 보낸 날 (하루에 한 번만)
--   official_doc_files     첨부 (드라이브 파일, 보는 사람 권한으로 다시 확인)
--   official_doc_notes     검토 의견과 기록 (kind 'comment' 사람이 쓴 의견 / 'event' 등록·상태·담당 바뀜 등 자동 기록)
-- 보기: 직원 누구나 (회사 공문 대장). 고치기: 등록한 사람 · 담당자 · 담당 부서 사람 · 관리자. 지우기: 등록한 사람 · 관리자
-- id 는 AUTOINCREMENT: 채팅방의 공문 카드가 지운 번호의 새 공문을 열지 않게
CREATE TABLE official_docs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  dir          TEXT NOT NULL CHECK (dir IN ('in', 'out')),
  year         INTEGER NOT NULL,
  seq          INTEGER NOT NULL,
  doc_no       TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  org          TEXT NOT NULL,
  org_ref      TEXT NOT NULL DEFAULT '',
  doc_date     TEXT NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL CHECK (status IN ('접수', '검토중', '처리완료', '작성중', '발송완료', '철회')),
  department   TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  assignee_id  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  due_date     TEXT NULL,
  reply_to     INTEGER NULL REFERENCES official_docs(id) ON DELETE SET NULL,
  cc           TEXT NOT NULL DEFAULT '',
  signer       TEXT NOT NULL DEFAULT '',
  created_by   INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  sent_at      TEXT NULL,
  done_at      TEXT NULL,
  due_reminded TEXT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  UNIQUE (dir, year, seq)
);
CREATE INDEX idx_docs_list ON official_docs (dir, status, doc_date);
CREATE INDEX idx_docs_assignee ON official_docs (assignee_id, status);
CREATE INDEX idx_docs_due ON official_docs (due_date, status);
CREATE INDEX idx_docs_reply ON official_docs (reply_to);

CREATE TABLE official_doc_files (
  doc_id     INTEGER NOT NULL REFERENCES official_docs(id) ON DELETE CASCADE,
  file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_id, file_id)
);

CREATE TABLE official_doc_notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     INTEGER NOT NULL REFERENCES official_docs(id) ON DELETE CASCADE,
  user_id    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'event')),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_doc_notes ON official_doc_notes (doc_id, id);
