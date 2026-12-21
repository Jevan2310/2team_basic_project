-- AI 비서 이름 (2026-12-21): 사람마다 자기 비서 이름 (나에게만 보임). 비어 있으면 기본 이름 'TAVO AI' (shared/botName.js)
ALTER TABLE users ADD COLUMN bot_name TEXT NULL;

-- 봇 사용자 이름: "드라이브 봇" → 기본 이름 (사람마다 다른 이름은 화면이 bot_name 으로 바꿔 보여 줌)
UPDATE users SET nickname = 'TAVO AI' WHERE role = 'bot' AND nickname = '드라이브 봇';
