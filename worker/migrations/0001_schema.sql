-- TeamTalk D1(SQLite) 스키마 — MySQL 판(db/schema.sql, 마이그레이션 015 까지)을 그대로 옮김
-- 실행: npx wrangler d1 migrations apply teamtalk --local   (배포 DB 는 --remote)
--
-- MySQL 과 다른 점
--   · 시각은 한국 시간 글자 'YYYY-MM-DD HH:MM:SS' (MySQL 서버가 KST 로 돌던 것과 같게) → DEFAULT (datetime('now', '+9 hours'))
--   · BOOLEAN 은 0/1, JSON 은 TEXT, AUTO_INCREMENT 는 INTEGER PRIMARY KEY
--   · ON UPDATE CURRENT_TIMESTAMP 는 없어서 updated_at 을 트리거로
--   · 봇 검색(FULLTEXT ngram) 은 FTS5 trigram (한국어 3글자 이상 부분 검색)
-- 외래 키는 D1 이 기본으로 검사한다.

CREATE TABLE departments (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                       -- 'pbkdf2$반복$소금$해시' (원문 저장 금지). 봇은 '!'
  nickname      TEXT NOT NULL,
  department    TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  role          TEXT NOT NULL DEFAULT 'user',        -- user / admin / bot
  avatar_url    TEXT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

CREATE TABLE rooms (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'group',          -- group / bot / direct / department
  created_by  INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  owner_id    INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
  direct_key  TEXT NULL UNIQUE,
  department  TEXT NULL UNIQUE REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  UNIQUE (type, owner_id)
);

CREATE TABLE room_members (
  room_id               INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_message_id  INTEGER NULL,
  joined_at             TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE messages (
  id          INTEGER PRIMARY KEY,
  room_id     INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  type        TEXT NOT NULL DEFAULT 'text',
  content     TEXT NOT NULL,
  metadata    TEXT NULL,                              -- JSON 글자
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  edited_at   TEXT NULL,
  deleted_at  TEXT NULL
);
CREATE INDEX idx_room_message ON messages (room_id, id);

CREATE TABLE message_reactions (
  message_id  INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji       TEXT NOT NULL,                          -- SQLite 글자 비교는 기본이 바이트 비교(BINARY) → 이모지끼리 섞이지 않음
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (message_id, user_id, emoji)
);

-- ── 공유 드라이브 (파일 내용은 R2 의 stored_name 키) ──
CREATE TABLE folders (
  id                   INTEGER PRIMARY KEY,
  parent_id            INTEGER NULL REFERENCES folders(id) ON DELETE CASCADE,
  name                 TEXT NOT NULL,
  inherit_permissions  INTEGER NOT NULL DEFAULT 1,
  bot_enabled          INTEGER NOT NULL DEFAULT 0,
  created_by           INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at           TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  deleted_at           TEXT NULL,
  deleted_by           INTEGER NULL REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_folder_parent ON folders (parent_id);

CREATE TABLE files (
  id             INTEGER PRIMARY KEY,
  folder_id      INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  original_name  TEXT NOT NULL,
  stored_name    TEXT NOT NULL UNIQUE,                -- R2 키 (무작위 32자)
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL,
  uploaded_by    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  deleted_at     TEXT NULL,
  deleted_by     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_file_folder ON files (folder_id);

CREATE TABLE file_activity (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  folder_id   INTEGER NULL,
  file_id     INTEGER NULL,
  detail      TEXT NULL,                              -- JSON 글자
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_activity_time ON file_activity (created_at);

CREATE TABLE folder_permissions (
  id            INTEGER PRIMARY KEY,
  folder_id     INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  subject_type  TEXT NOT NULL CHECK (subject_type IN ('user', 'department', 'all')),
  user_id       INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
  department    TEXT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE CASCADE,
  subject_key   TEXT NOT NULL,
  level         TEXT NOT NULL CHECK (level IN ('view', 'edit', 'manage')),
  granted_by    INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  UNIQUE (folder_id, subject_key)
);

-- ── AI 봇 검색 ──
CREATE TABLE bot_index (
  file_id      INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  stored_name  TEXT NOT NULL,
  name         TEXT NOT NULL,
  status       TEXT NOT NULL,                         -- ok / empty / unsupported / error
  chunk_count  INTEGER NOT NULL DEFAULT 0,
  indexed_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

CREATE TABLE file_chunks (
  id           INTEGER PRIMARY KEY,
  file_id      INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  chunk_index  INTEGER NOT NULL,
  content      TEXT NOT NULL,
  UNIQUE (file_id, chunk_index)
);
-- 한국어 검색: FTS5 trigram (MySQL ngram 대신). file_chunks 와 트리거로 맞춤
CREATE VIRTUAL TABLE file_chunks_fts USING fts5(content, content='file_chunks', content_rowid='id', tokenize='trigram');
CREATE TRIGGER file_chunks_ai AFTER INSERT ON file_chunks BEGIN
  INSERT INTO file_chunks_fts(rowid, content) VALUES (new.id, new.content);
END;
CREATE TRIGGER file_chunks_ad AFTER DELETE ON file_chunks BEGIN
  INSERT INTO file_chunks_fts(file_chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
END;
CREATE TRIGGER file_chunks_au AFTER UPDATE ON file_chunks BEGIN
  INSERT INTO file_chunks_fts(file_chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
  INSERT INTO file_chunks_fts(rowid, content) VALUES (new.id, new.content);
END;

-- ── 구글 연동 ──
CREATE TABLE google_accounts (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  google_email   TEXT NULL,
  refresh_token  TEXT NOT NULL,                       -- 잠근 값 (AES-256-GCM)
  scope          TEXT NOT NULL,
  connected_at   TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

CREATE TABLE calendar_feeds (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  url           TEXT NOT NULL,                        -- 잠근 값
  connected_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

-- ── 캘린더 ──
CREATE TABLE calendar_events (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  start_date  TEXT NOT NULL,                          -- 'YYYY-MM-DD'
  end_date    TEXT NOT NULL,
  all_day     INTEGER NOT NULL DEFAULT 1,
  start_time  TEXT NULL,                              -- 'HH:MM'
  end_time    TEXT NULL,
  color       TEXT NOT NULL DEFAULT 'blue',
  memo        TEXT NOT NULL DEFAULT '',
  visibility  TEXT NOT NULL DEFAULT 'private',        -- private / people / teams / all
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_cal_user_range ON calendar_events (user_id, start_date, end_date);
CREATE INDEX idx_cal_shared_range ON calendar_events (visibility, start_date, end_date);

CREATE TABLE calendar_event_users (
  event_id  INTEGER NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX idx_ceu_user ON calendar_event_users (user_id);

CREATE TABLE calendar_event_departments (
  event_id    INTEGER NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  department  TEXT NOT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (event_id, department)
);
CREATE INDEX idx_ced_department ON calendar_event_departments (department);

-- updated_at 자동 갱신 (MySQL ON UPDATE CURRENT_TIMESTAMP 대신). 코드가 updated_at 을 직접 바꾸면 그 값 유지
CREATE TRIGGER folders_touch AFTER UPDATE ON folders WHEN new.updated_at = old.updated_at BEGIN
  UPDATE folders SET updated_at = datetime('now', '+9 hours') WHERE id = new.id;
END;
CREATE TRIGGER files_touch AFTER UPDATE ON files WHEN new.updated_at = old.updated_at BEGIN
  UPDATE files SET updated_at = datetime('now', '+9 hours') WHERE id = new.id;
END;
CREATE TRIGGER calendar_events_touch AFTER UPDATE ON calendar_events WHEN new.updated_at = old.updated_at BEGIN
  UPDATE calendar_events SET updated_at = datetime('now', '+9 hours') WHERE id = new.id;
END;
