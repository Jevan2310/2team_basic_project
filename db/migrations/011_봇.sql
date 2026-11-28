-- 12단계: AI 봇 (문서 찾아 답하기)
-- npm run db:migrate 로 실행. 새로 설치하면 schema.sql·seed.sql 에 들어 있다.
USE team_chat;

-- 봇 계정: 로그인할 수 없는 계정 (비밀번호 자리는 bcrypt 모양이 아닌 '!' → 어떤 비밀번호로도 맞지 않음, 로그인 코드에서도 role=bot 거절)
INSERT INTO users (username, password_hash, nickname, role)
SELECT 'bot', '!', '드라이브 봇', 'bot' FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'bot');

-- 봇 1:1 방: rooms.type = 'bot' (방 목록에는 그 사람에게만 보이고, 다른 사람은 들어갈 수 없음)
-- owner_id: 그 방의 주인 (사람 한 명당 봇 방 하나)
ALTER TABLE rooms ADD COLUMN owner_id INT NULL AFTER created_by,
  ADD CONSTRAINT fk_rooms_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  ADD UNIQUE KEY uq_rooms_bot_owner (type, owner_id);

-- 봇이 읽은 파일 기록: 지금 내용(stored_name)·이름으로 조각을 만들었는지 (바뀌면 다시 만든다)
CREATE TABLE bot_index (
  file_id      INT PRIMARY KEY,
  stored_name  CHAR(32) NOT NULL,                         -- 이 내용으로 만들었음 (편집기로 저장하면 바뀜)
  name         VARCHAR(255) NOT NULL,                     -- 이 이름으로 만들었음 (조각 첫 줄에 파일 이름을 넣어 이름으로도 찾게)
  status       VARCHAR(20) NOT NULL,                      -- ok / empty(글자 없음) / unsupported(읽을 수 없는 형식) / error
  chunk_count  INT NOT NULL DEFAULT 0,
  indexed_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
);

-- 파일에서 뽑은 글을 잘게 나눈 조각. 한국어 검색이 되게 ngram(2글자씩) 전문 검색 색인
CREATE TABLE file_chunks (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  file_id      INT NOT NULL,
  chunk_index  INT NOT NULL,
  content      TEXT NOT NULL,
  FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE,
  UNIQUE KEY uq_chunk (file_id, chunk_index),
  FULLTEXT KEY ft_chunk (content) WITH PARSER ngram
);

-- 봇이 읽어도 되는 폴더: 공통(전체가 보는 규정·양식)만 켜 둔다. 나머지는 폴더 관리자가 권한 창에서 켬
UPDATE folders SET bot_enabled = TRUE WHERE id = 1 AND name = '공통';
