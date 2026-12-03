-- 채팅방 종류 추가 준비: 1:1 방(direct), 부서방(department)
-- npm run db:migrate 로 실행. 새로 설치하면 schema.sql 에 들어 있다.
USE team_chat;

-- direct_key: 1:1 방의 두 사람을 "작은id:큰id" 로 적은 값 (예: '3:12') → 같은 두 사람의 방이 두 개 생기지 않게
-- department: 부서방이 어느 부서 것인지 → 부서마다 방 하나. 부서 이름이 바뀌면 같이 바뀌고,
--             부서가 없어지면 NULL 이 되어 아무에게도 안 보인다 (대화 기록은 남음)
-- 둘 다 해당 없는 방은 NULL (UNIQUE 는 NULL 을 여러 개 허용)
ALTER TABLE rooms
  ADD COLUMN direct_key  VARCHAR(25) NULL AFTER owner_id,
  ADD COLUMN department  VARCHAR(50) NULL AFTER direct_key,
  ADD UNIQUE KEY uq_rooms_direct_key (direct_key),
  ADD UNIQUE KEY uq_rooms_department (department),
  ADD CONSTRAINT fk_rooms_department FOREIGN KEY (department) REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL;
