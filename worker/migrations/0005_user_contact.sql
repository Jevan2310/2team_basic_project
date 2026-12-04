-- 프로필 연락처: 이메일·전화 (선택). 사람 목록·프로필(publicProfile)로는 남에게 내보내지 않는다
-- 이메일은 구글 문서 공유에 쓴다 (구글 계정을 TeamTalk 에 연결하지 않은 사람에게 공유할 때) → 공유 창에서 문서 만든 사람에게는 보임
ALTER TABLE users ADD COLUMN email TEXT NULL;
ALTER TABLE users ADD COLUMN phone TEXT NULL;
