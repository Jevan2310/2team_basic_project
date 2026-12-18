import { useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 오류 신고 '처리하기' 창 (2026-12-18, 대시보드 '오류 신고')
//   처리 중 / 처리 완료를 고르고 답변을 적음 → 보낸 사람이 설정 › 문제 신고에서 봄
//   처리 완료 → 보낸 사람에게 알림 + 대시보드 목록에서 빠짐. 처리 중 → 답변만 저장, 목록에 남음
//   서버: POST /api/admin/ops/reports/:id/handle { state, reply } (worker/src/modules/opsReports/opsReports.service.js)
const STATES = [
  { key: 'doing', label: '처리 중', hint: '보고 있어요 · 답변만 먼저' },
  { key: 'done', label: '처리 완료', hint: '고쳤어요 · 끝' },
];
const REPLY_MAX = 500;

export default function OpsReportDialog({ report, onClose, onDone }) {
  const { token } = useAuth();
  const [state, setState] = useState('');
  const [reply, setReply] = useState(report.reply ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const ready = state && reply.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError('');
    try {
      await api(`/admin/ops/reports/${report.id}/handle`, { method: 'POST', token, body: { state, reply: reply.trim() } });
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  return (
    <Dialog title={`오류 신고 처리하기 #${report.id}`} className="fw-dialog" onClose={() => !sending && onClose()}>
      <form className="fw" onSubmit={submit}>
        <dl className="fr-info">
          <div>
            <dt>보낸 사람</dt>
            <dd>{report.who}</dd>
          </div>
          <div>
            <dt>화면</dt>
            <dd>{report.page}</dd>
          </div>
          <div>
            <dt>받은 때</dt>
            <dd>{report.at}</dd>
          </div>
        </dl>
        <div className="fw-preview or-preview">
          <strong>{report.title}</strong>
          {report.body && <span>{report.body}</span>}
        </div>

        <fieldset className="rp-reasons">
          <legend>처리 상태</legend>
          {STATES.map((s) => (
            <label key={s.key} className={`rp-reason or-${s.key} ${state === s.key ? 'on' : ''}`} title={s.hint}>
              <input type="radio" name="report-state" value={s.key} checked={state === s.key} onChange={() => setState(s.key)} />
              {s.label}
              <small>{s.hint}</small>
            </label>
          ))}
        </fieldset>

        <label className="rp-detail">
          <span>답변 (꼭 적어 주세요 · 보낸 사람이 봐요)</span>
          <textarea
            id="report-reply"
            value={reply}
            onChange={(e) => setReply(e.target.value.slice(0, REPLY_MAX))}
            rows={3}
            placeholder="예: 원인을 찾아 고쳤어요. 새로고침하면 돼요."
          />
          <small>
            {reply.length}/{REPLY_MAX}
          </small>
        </label>

        <p className="rp-note">처리 완료하면 보낸 사람에게 알림이 가고 대시보드 목록에서 빠져요. 기록은 데이터 탭 '오류 신고'와 로그 탭에 남아요.</p>
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="fw-buttons">
          <button type="button" className="fw-cancel" onClick={onClose} disabled={sending}>취소</button>
          <button type="submit" className="fw-send" disabled={!ready || sending}>
            {sending ? '저장하는 중…' : '저장'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
