-- 0028: 오류 신고(ops_reports) 답변 (2026-12-18)
--   사용자가 설정 › 문제 신고에서 보냄 → 관리자 대시보드 '오류 신고'의 '처리하기' 창에서 처리 중 / 처리 완료 + 답변
--   reply        : 관리자 답변 (보낸 사람이 설정 › 문제 신고에서 봄, 최대 500자)
--   reply_unread : 1 = 처리 완료 답변을 보낸 사람이 아직 안 봄 (설정 목록의 '새 답변' 표시). 설정 › 문제 신고를 열면 0
ALTER TABLE ops_reports ADD COLUMN reply TEXT NOT NULL DEFAULT '';
ALTER TABLE ops_reports ADD COLUMN reply_unread INTEGER NOT NULL DEFAULT 0 CHECK (reply_unread IN (0, 1));
CREATE INDEX idx_ops_reports_user ON ops_reports (user_id, id);
