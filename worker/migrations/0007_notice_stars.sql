-- 공지 "중요 표시" (★) — 사람마다 따로. 내가 표시한 공지는 읽은 뒤에도 공지 화면에 크게 보임
CREATE TABLE notice_stars (
  notice_id  INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starred_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (notice_id, user_id)
);
CREATE INDEX idx_notice_stars_user ON notice_stars (user_id);
