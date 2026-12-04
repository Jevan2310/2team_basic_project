-- 구글 문서 파일 (드라이브 "새 파일 → 구글 문서·시트·슬라이드")
-- 파일 내용은 만든 사람의 구글 드라이브에 있고, TeamTalk 드라이브(files)에는 이름·폴더·권한만 둔다.
--   files.stored_name = 'google:<구글 파일 id>' (R2 에는 아무것도 없음), size_bytes = 0
-- 공유: TeamTalk 폴더 권한대로 만든 사람의 구글 계정이 열어 보는 사람의 구글 계정에 권한을 준다
--   보기 → 구글 "뷰어"(reader), 편집·관리 → 구글 "편집자"(writer)
CREATE TABLE google_files (
  file_id     INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  google_id   TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL CHECK (kind IN ('document', 'spreadsheet', 'presentation')),
  owner_id    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,  -- 구글 쪽 주인 (만든 사람)
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

-- 구글에 준 공유 (나중에 권한이 바뀌거나 휴지통에 가면 거두거나 바꾸려고 기억)
CREATE TABLE google_file_shares (
  file_id        INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  google_email   TEXT NOT NULL,
  permission_id  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('reader', 'writer')),
  shared_at      TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (file_id, user_id)
);
