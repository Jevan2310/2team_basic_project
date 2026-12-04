-- 구글 문서 파일 (드라이브 "새 파일 → 구글 문서·시트·슬라이드", 워드·엑셀·PPT → 구글 사본)
-- 파일 내용은 만든 사람의 구글 드라이브("TeamTalk" 폴더)에 있고, TeamTalk 드라이브(files)에는 이름·폴더만 둔다.
--   files.stored_name = 'google:<구글 파일 id>' (R2 에는 아무것도 없음), size_bytes = 0
-- 공유는 구글 권한 그대로 (DB 에 따로 두지 않음): 만든 사람이 TeamTalk 공유 창·구글 화면에서 정하고, 관리자는 언제나 편집자
CREATE TABLE google_files (
  file_id     INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  google_id   TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL CHECK (kind IN ('document', 'spreadsheet', 'presentation')),
  owner_id    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,  -- 구글 쪽 주인 (만든 사람)
  owner_email TEXT NULL,  -- 만든 사람이 그때 연결한 구글 계정 (나중에 다른 계정으로 바꿔 연결하면 이 문서는 그 계정으로 못 다룸)
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
