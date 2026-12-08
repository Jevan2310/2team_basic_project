-- 공지 (시연 데이터 → 실제 저장)
--   scope = 'all'        전체 공지 (관리자만 씀, 모든 직원에게)
--   scope = 'department' 부서 공지 (그 부서 사람이 씀, 그 부서 사람에게) — department 에 부서 이름
--   must    필독 (읽음 확인을 따로 챙김, 안 읽은 사람에게 다시 알리기)
--   pinned  목록 맨 위 고정
--   reminded_at 마지막 "다시 알리기" 시각 (너무 자주 보내지 않게)
--   event_date·event_start·event_end  일시 (선택) — 날짜가 있으면 대상자의 캘린더에 "공지"로 보임. 시작 시각 없으면 종일
-- id 는 AUTOINCREMENT: 지운 공지 번호를 새 공지가 다시 쓰지 않게 (채팅방의 옛 공지 카드가 엉뚱한 공지를 열지 않게)
-- 고치기·지우기는 쓴 사람과 관리자만. 읽음은 notice_reads, 첨부(드라이브 파일)는 notice_files
CREATE TABLE notices (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  scope       TEXT NOT NULL DEFAULT 'all',
  department  TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  must        INTEGER NOT NULL DEFAULT 0,
  pinned      INTEGER NOT NULL DEFAULT 0,
  author_id   INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  reminded_at TEXT NULL,
  event_date  TEXT NULL,
  event_start TEXT NULL,
  event_end   TEXT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_notices_scope ON notices (scope, department);
CREATE INDEX idx_notices_event ON notices (event_date);

-- 누가 언제 읽었나 (공지를 열면 한 줄)
CREATE TABLE notice_reads (
  notice_id INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (notice_id, user_id)
);
CREATE INDEX idx_notice_reads_user ON notice_reads (user_id);

-- 첨부한 드라이브 파일 (파일을 영구 삭제하면 첨부에서도 빠짐). 보는 사람 권한으로 다시 확인해서 보여 줌
CREATE TABLE notice_files (
  notice_id  INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (notice_id, file_id)
);

-- ★ 중요 표시 — 사람마다 따로 (나만 보임). 표시한 공지는 읽은 뒤에도 공지 화면에 크게
CREATE TABLE notice_stars (
  notice_id  INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starred_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (notice_id, user_id)
);
CREATE INDEX idx_notice_stars_user ON notice_stars (user_id);
