-- 채팅 신고 (2026-12-18) — 메시지 메뉴의 '신고'가 ops_chat_flags(0019)에 kind = 'report' 로 한 줄 넣는다. 칸 두 개 + 색인 하나만 추가
--   reporter_id  신고한 사람 (관리자에게만 보임, 메시지를 쓴 사람에게는 알리지 않음)
--   excerpt      신고한 때의 메시지 글 (최대 500자). 신고된 메시지만 관리자가 내용을 볼 수 있게 하고,
--                나중에 원글을 고치거나 지워도 무엇을 신고했는지 남게 한다. 금칙어(profanity) 줄은 비워 둔다
--   같은 사람이 같은 메시지를 두 번 신고하지 못하게 (message_id, reporter_id) 로 막는다
ALTER TABLE ops_chat_flags ADD COLUMN reporter_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE ops_chat_flags ADD COLUMN excerpt TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX idx_ops_flags_report ON ops_chat_flags (message_id, reporter_id) WHERE kind = 'report';
