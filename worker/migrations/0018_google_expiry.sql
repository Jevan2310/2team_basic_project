-- 구글 계정 연결 유지기간 (2026-12-17) — 새 표 두 개만 추가, 기존 표 · 데이터는 그대로
--
-- ① 관리자가 화면에서 바꾸는 설정 값 (이름 → 값)
--    google_link_days: 연결한 날부터 며칠 동안 유지할지. 줄이 없으면 무제한 (처음 상태)
CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);

-- ② 구글 연결이 끊긴 사람에게 보여 줄 알림 (한 사람에 하나). 접속 중이 아니었어도 다음에 들어오면 보이게 남겨 둔다
--    reason 'expired' 관리자가 정한 기간이 지남 · 'revoked' 구글 쪽에서 끊김 (권한 취소 · 오래 안 씀)
--    본인이 닫거나 다시 연결하면 지워진다
CREATE TABLE google_lost_links (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  google_email  TEXT NULL,
  reason        TEXT NOT NULL CHECK (reason IN ('expired', 'revoked')),
  lost_at       TEXT NOT NULL DEFAULT (datetime('now', '+9 hours'))
);
