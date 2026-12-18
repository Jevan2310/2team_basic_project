import { useUnread } from './useUnread.js';
import { useLocation, useNavigate } from 'react-router-dom';
import { isMessengerPath } from '../workspace/paths.js';
import { useChatWidget } from '../chat/useChatWidget.js';
import Icon from '../components/common/Icon.jsx';

// 알림 (2026-12-16): 화면 오른쪽 위 한 곳에서 **하나씩** — 여러 개가 오면 줄을 서서 앞의 것이 사라진 뒤 다음 것 (휴대폰은 위쪽 가운데)
// 모양은 모두 같게: [종류 아이콘] 제목 / 내용 [+남은 수][✕] + 아래 남은 시간 줄. 색은 보라 하나 (실패만 빨강)
// 종류(kind): 메시지(없음) · file · notice · meeting · report · document · info(앱 안내: 전달 완료 · 결재) · error(실패)
// 누르면: 메시지는 그 방, link 가 있으면 그 화면. 누르거나 ✕ 하면 바로 다음 알림
const ICON = { file: 'folder', notice: 'megaphone', meeting: 'door', report: 'clipboard', opsreport: 'send', document: 'doc-seal', info: 'check', error: 'close' };
const stripEmoji = (s = '') => String(s).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');

export default function Toasts() {
  const { toasts, dismiss } = useUnread();
  const { open } = useChatWidget();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const t = toasts[0];
  if (!t) return null;
  const waiting = toasts.length - 1;
  const clickable = Boolean(t.link || t.roomId);
  const go = () => {
    dismiss(t.id);
    if (t.link) navigate(t.link);
    else if (t.roomId) {
      if (isMessengerPath(pathname)) navigate(`/rooms/${t.roomId}`); // 메인 화면이면 가운데에 그 방
      else open(t.roomId);
    }
  };
  const title = t.roomName ? stripEmoji(t.roomName) : null;
  const body = t.author ? `${t.author}: ${t.content}` : t.content; // 안내 글(초대 등)은 보낸 사람 없이 내용만

  return (
    <div className="toasts" role="status" aria-live="polite">
      <div key={t.id} className={`toast ${t.kind === 'error' ? 'toast-error' : ''}`}>
        <span className="toast-icon" aria-hidden="true">
          <Icon name={ICON[t.kind] ?? 'chat'} size={16} />
        </span>
        <button type="button" className="toast-main" onClick={clickable ? go : () => dismiss(t.id)}>
          {title && <strong>{title}</strong>}
          <span className={title ? '' : 'toast-only'}>{body}</span>
        </button>
        <span className="toast-side">
          {waiting > 0 && <span className="toast-more" title={`알림 ${waiting}개 더 있어요`}>+{waiting}</span>}
          <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="알림 닫기">
            <Icon name="close" size={14} />
          </button>
        </span>
        <span className="toast-timer" style={{ animationDuration: `${t.ms ?? 4000}ms` }} aria-hidden="true" />
      </div>
    </div>
  );
}
