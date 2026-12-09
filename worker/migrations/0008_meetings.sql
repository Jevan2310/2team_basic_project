-- 회의실 예약 (시연 데이터 → 실제 저장)
--   meeting_rooms       회의실 (관리자가 추가·고치기·잠시 닫기). 닫은 회의실은 새 예약만 막고 있던 예약은 그대로
--   meeting_bookings    예약 한 건 = 한 회의실 · 하루 · 시작~끝 (30분 단위 'HH:MM'). 같은 회의실·날짜에 시간이 겹치면 안 됨 (서버가 막음)
--                       series_id: 매주 반복으로 만든 예약끼리 같은 값 (첫 예약 id) → "이후 반복 모두 취소"
--   meeting_attendees   초대한 참석자 (예약한 사람은 빼고). 참석자 캘린더·홈에도 보임
-- 고치기·취소는 예약한 사람과 관리자만. 참석자는 "참석 빠지기"만
-- id 는 AUTOINCREMENT: 지운 예약 번호를 새 예약이 다시 쓰지 않게 (채팅방의 옛 예약 카드가 엉뚱한 예약을 열지 않게)
CREATE TABLE meeting_rooms (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  location    TEXT NOT NULL DEFAULT '',
  capacity    INTEGER NOT NULL DEFAULT 4,
  equipment   TEXT NOT NULL DEFAULT '',
  open        INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

INSERT INTO meeting_rooms (name, location, capacity, equipment, sort_order) VALUES
  ('대회의실', '3층', 12, '프로젝터 · 화이트보드', 1),
  ('소회의실 A', '3층', 6, 'TV', 2),
  ('소회의실 B', '4층', 4, '', 3),
  ('화상회의실', '4층', 8, '화상 장비 · TV', 4);

CREATE TABLE meeting_bookings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id     INTEGER NOT NULL REFERENCES meeting_rooms(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  start_time  TEXT NOT NULL,
  end_time    TEXT NOT NULL,
  title       TEXT NOT NULL,
  memo        TEXT NOT NULL DEFAULT '',
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id   INTEGER NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
CREATE INDEX idx_meeting_bookings_room ON meeting_bookings (room_id, date, start_time);
CREATE INDEX idx_meeting_bookings_date ON meeting_bookings (date);
CREATE INDEX idx_meeting_bookings_owner ON meeting_bookings (owner_id, date);
CREATE INDEX idx_meeting_bookings_series ON meeting_bookings (series_id);

CREATE TABLE meeting_attendees (
  booking_id  INTEGER NOT NULL REFERENCES meeting_bookings(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (booking_id, user_id)
);
CREATE INDEX idx_meeting_attendees_user ON meeting_attendees (user_id);
