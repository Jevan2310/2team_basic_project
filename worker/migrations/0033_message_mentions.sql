-- 메시지 멘션 (2026-12-21 홈 개편 2차): 채팅에서 @이름 으로 부른 사람을 사용자 ID 로 저장
--   홈 "나를 언급한 메시지" 목록용. 읽음은 따로 두지 않고 그 방 책갈피(room_members.last_read_message_id)로 판단
--   메시지가 지워지면(실제 삭제·방 삭제) 같이 지워지고, 화면에서는 deleted_at 이 있는 글을 뺀다
CREATE TABLE message_mentions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX idx_mention_user ON message_mentions (user_id, message_id);
