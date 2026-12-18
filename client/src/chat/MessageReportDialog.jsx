import { useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import Dialog from '../components/common/Dialog.jsx';
import Icon from '../components/common/Icon.jsx';

// 메시지 신고 창 (2026-12-18): 메시지 메뉴 '신고' → 사유를 골라 보냄 → 관리자 대시보드 '채팅에서 확인할 것'
//   신고한 사람은 관리자에게만 보이고 메시지를 쓴 사람에게는 알리지 않음. 메시지는 자동으로 가리지 않고 관리자가 확인
//   사유 목록은 서버(worker/src/modules/messages/reports.service.js REPORT_REASONS)와 같아야 함
const REASONS = [
  { key: 'abuse', label: '욕설 · 비하' },
  { key: 'harass', label: '괴롭힘' },
  { key: 'privacy', label: '개인정보 노출' },
  { key: 'spam', label: '스팸 · 광고' },
  { key: 'other', label: '기타' },
];
const DETAIL_MAX = 200;

function previewOf(m) {
  if (m.type === 'text') return { icon: null, text: m.content };
  if (m.type === 'file') return { icon: 'file', text: '파일 카드' };
  if (m.type === 'folder') return { icon: 'folder', text: '폴더 카드' };
  return { icon: 'clipboard', text: m.content || '업무 카드' };
}

export default function MessageReportDialog({ message, roomId, onClose, onDone }) {
  const { token } = useAuth();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const needDetail = reason === 'other';
  const ready = reason && (!needDetail || detail.trim());

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError('');
    try {
      await api(`/rooms/${roomId}/messages/${message.id}/report`, { method: 'POST', token, body: { reason, detail: detail.trim() } });
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  const preview = previewOf(message);
  return (
    <Dialog title="메시지 신고" className="fw-dialog" onClose={() => !sending && onClose()}>
      <form className="fw" onSubmit={submit}>
        <div className="fw-preview">
          {preview.icon && <Icon name={preview.icon} size={16} />}
          <span>
            <b>{message.user?.nickname ?? '알 수 없음'}</b> · {preview.text}
          </span>
        </div>

        <fieldset className="rp-reasons">
          <legend>무엇이 문제인가요?</legend>
          {REASONS.map((r) => (
            <label key={r.key} className={`rp-reason ${reason === r.key ? 'on' : ''}`}>
              <input type="radio" name="report-reason" value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} />
              {r.label}
            </label>
          ))}
        </fieldset>

        <label className="rp-detail">
          <span>{needDetail ? '사유 (꼭 적어 주세요)' : '더 알릴 내용 (선택)'}</span>
          <textarea
            id="report-detail"
            value={detail}
            onChange={(e) => setDetail(e.target.value.slice(0, DETAIL_MAX))}
            rows={3}
            placeholder="관리자가 확인할 때 참고해요"
          />
          <small>
            {detail.length}/{DETAIL_MAX}
          </small>
        </label>

        <p className="rp-note">신고한 사람은 관리자에게만 보이고, 메시지를 쓴 사람에게는 알리지 않아요. 메시지는 관리자가 확인한 뒤 처리해요.</p>
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="fw-buttons">
          <button type="button" className="fw-cancel" onClick={onClose} disabled={sending}>취소</button>
          <button type="submit" className="fw-send rp-send" disabled={!ready || sending}>
            {sending ? '보내는 중…' : '신고하기'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
