-- 기본 데이터 (MySQL 판 db/seed.sql 과 같음). 시험 사용자는 비밀번호 해시가 필요해서 npm run seed:users (scripts/seed-users.mjs)

INSERT INTO rooms (name, type) VALUES
  ('📢 전체 공지', 'group'),
  ('💬 자유 채팅', 'group');

INSERT INTO departments (name, sort_order) VALUES
  ('경영지원팀', 10), ('인사팀', 20), ('기획팀', 30), ('개발팀', 40), ('디자인팀', 50), ('영업팀', 60);

-- 공유 드라이브 기본 폴더 + 권한 (공통=전체 보기, 양식=경영지원팀 편집, 팀 폴더=그 팀 편집, 인사팀=상속 끊음 🔒)
INSERT INTO folders (id, parent_id, name) VALUES
  (1, NULL, '공통'), (2, 1, '양식'), (3, NULL, '개발팀'), (4, NULL, '디자인팀'), (5, NULL, '인사팀');
UPDATE folders SET inherit_permissions = 0 WHERE id = 5;
INSERT INTO folder_permissions (folder_id, subject_type, user_id, department, subject_key, level) VALUES
  (1, 'all', NULL, NULL, 'all', 'view'),
  (2, 'department', NULL, '경영지원팀', 'dept:경영지원팀', 'edit'),
  (3, 'department', NULL, '개발팀', 'dept:개발팀', 'edit'),
  (4, 'department', NULL, '디자인팀', 'dept:디자인팀', 'edit'),
  (5, 'department', NULL, '인사팀', 'dept:인사팀', 'edit');

-- 봇 계정 (로그인 불가: 비밀번호 자리 '!' + 로그인 코드가 role=bot 거절). 공통 폴더만 봇이 읽음
INSERT INTO users (username, password_hash, nickname, role) VALUES ('bot', '!', '드라이브 봇', 'bot');
UPDATE folders SET bot_enabled = 1 WHERE id = 1;
