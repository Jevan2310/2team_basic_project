-- 봇 방 첫 인사 문구 고치기 (2026-12-16): 단체방 "@봇" 부르기를 뺐으므로 예전 안내를 새 안내로
-- 이미 만들어진 봇 방의 인사 메시지만 (type = 'bot', 그 문장이 들어 있는 것). 다른 메시지는 건드리지 않음
UPDATE messages
   SET content = REPLACE(content, '단체 채팅방에서는 "@봇 질문"처럼 물어보면 돼요.', '채팅방 오른쪽 아래 🤖 를 누르면 언제든 이 대화를 열 수 있어요 (나만 보여요).')
 WHERE type = 'bot' AND instr(content, '단체 채팅방에서는 "@봇 질문"처럼 물어보면 돼요.') > 0;
UPDATE messages
   SET content = REPLACE(content, '다른 채팅방에서는 입력칸의 🤖 버튼을 누르고 물어보면 돼요 (답은 나만 보여요).', '채팅방 오른쪽 아래 🤖 를 누르면 언제든 이 대화를 열 수 있어요 (나만 보여요).')
 WHERE type = 'bot' AND instr(content, '다른 채팅방에서는 입력칸의 🤖 버튼을 누르고 물어보면 돼요 (답은 나만 보여요).') > 0;
