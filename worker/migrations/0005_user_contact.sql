-- 프로필 연락처
--   work_email   회사 메일 (필수 — 가입 때 받음. 이 칸이 생기기 전에 가입한 사람은 비어 있어서 프로필에서 넣게 안내)
--   google_email 구글 메일 (선택) — 구글 문서를 공유받을 구글 계정 (TeamTalk 에 구글 계정을 연결했으면 그쪽이 먼저)
--   office_phone 사내 전화번호 (필수, 내선 가능)
--   mobile_phone 핸드폰 번호 (선택)
-- 사람 목록·프로필(publicProfile)로는 남에게 내보내지 않는다 (구글 메일은 구글 문서 공유 창에서 문서 만든 사람에게 보임)
ALTER TABLE users ADD COLUMN work_email TEXT NULL;
ALTER TABLE users ADD COLUMN google_email TEXT NULL;
ALTER TABLE users ADD COLUMN office_phone TEXT NULL;
ALTER TABLE users ADD COLUMN mobile_phone TEXT NULL;
