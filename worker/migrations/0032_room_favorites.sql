-- 채팅방 즐겨찾기 (2026-12-21 홈 개편): 사람마다 자기 즐겨찾기 대화방. 홈 "즐겨찾기 대화"에 보임
--   왼쪽 아이콘 줄의 업무 즐겨찾기(client railFavorites.js · 브라우저 저장)와는 따로 관리
--   방이 지워지거나 사람이 지워지면 같이 지워짐. 방에서 나가면 목록에서만 빠지고(GET /api/rooms 가 걸러 줌) 다시 들어오면 그대로
CREATE TABLE room_favorites (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  PRIMARY KEY (user_id, room_id)
);
