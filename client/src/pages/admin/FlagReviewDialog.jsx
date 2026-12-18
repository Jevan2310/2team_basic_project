import { useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 채팅 신고 · 금칙어 '확인하기' 창 (2026-12-18, 대시보드 '채팅에서 확인할 것')
//   정상 · 주의 · 경고 중 하나를 고르고 사유를 적으면 처리 끝 → 대시보드 목록에서 빠지고, 데이터 탭 '채팅 신고 · 금칙어'에 결과 · 사유가 남음
//   서버: POST /api/admin/ops/chat-flags/:id/review { result, note } (worker/src/modules/messages/reports.service.js)
const RESULTS = [
  { key: 'ok', label: '정상', hint: '문제 없음 · 잘못 걸림' },
  { key: 'warn', label: '주의', hint: '가벼운 문제' },
  { key: 'critical', label: '경고', hint: '심각 · 조치 필요' },
];
const NOTE_MAX = 200;

export default function FlagReviewDialog({ flag, onClose, onDone }) {
  const { token } = useAuth();
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const ready = result && note.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError('');
    try {
      await api(`/admin/ops/chat-flags/${flag.id}/review`, { method: 'POST', token, body: { result, note: note.trim() } });
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  return (
    <Dialog title={`${flag.kind} 확인하기`} className="fw-dialog" onClose={() => !sending && onClose()}>
      <form className="fw" onSubmit={submit}>
        <dl className="fr-info">
          <div>
            <dt>방 · 쓴 사람</dt>
            <dd>
              {flag.room ?? '지운 방'} · {flag.who}
            </dd>
          </div>
          <div>
            <dt>{flag.kind === '신고' ? '신고 사유' : '걸린 낱말'}</dt>
            <dd>{flag.reason}</dd>
          </div>
          {flag.reporter && (
            <div>
              <dt>신고한 사람</dt>
              <dd>{flag.reporter}</dd>
            </div>
          )}
          <div>
            <dt>때</dt>
            <dd>{flag.at}</dd>
          </div>
        </dl>
        {flag.excerpt && (
          <div className="fw-preview">
            <span>{flag.excerpt}</span>
          </div>
        )}

        <fieldset className="rp-reasons">
          <legend>확인 결과</legend>
          {RESULTS.map((r) => (
            <label key={r.key} className={`rp-reason fr-${r.key} ${result === r.key ? 'on' : ''}`} title={r.hint}>
              <input type="radio" name="review-result" value={r.key} checked={result === r.key} onChange={() => setResult(r.key)} />
              {r.label}
              <small>{r.hint}</small>
            </label>
          ))}
        </fieldset>

        <label className="rp-detail">
          <span>확인한 사유 (꼭 적어 주세요)</span>
          <textarea
            id="review-note"
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
            rows={3}
            placeholder="예: 농담으로 쓴 말이라 문제 없음 / 당사자에게 주의 안내함"
          />
          <small>
            {note.length}/{NOTE_MAX}
          </small>
        </label>

        <p className="rp-note">확인하면 대시보드 목록에서 빠져요. 결과와 사유는 데이터 탭 '채팅 신고 · 금칙어'와 로그 탭에 남아요.</p>
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="fw-buttons">
          <button type="button" className="fw-cancel" onClick={onClose} disabled={sending}>취소</button>
          <button type="submit" className="fw-send" disabled={!ready || sending}>
            {sending ? '저장하는 중…' : '확인 완료'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
