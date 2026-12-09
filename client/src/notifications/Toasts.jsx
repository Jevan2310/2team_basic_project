import { useUnread } from './useUnread.js';
import { useLocation, useNavigate } from 'react-router-dom';
import { isMessengerPath } from '../workspace/paths.js';
import { useChatWidget } from '../chat/useChatWidget.js';

// 화면 오른쪽 아래(채팅 버튼 위) 새 메시지·파일 알림. 메시지는 누르면 채팅 팝업이 그 방으로, 파일은 드라이브의 그 파일로
export default function Toasts() {
  const { toasts, dismiss } = useUnread();
  const { open } = useChatWidget();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (!toasts.length) return null;

  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          className="toast"
          onClick={() => {
            dismiss(t.id);
            if (t.kind === 'file' || t.kind === 'notice' || t.kind === 'meeting') navigate(t.link);
            else if (isMessengerPath(pathname)) navigate(`/rooms/${t.roomId}`); // 메인 화면이면 가운데에 그 방
            else open(t.roomId);
          }}
        >
          <strong>{t.roomName}</strong>
          <span>
            {t.author ? `${t.author}: ${t.content}` : t.content /* 안내 글(초대 등)은 보낸 사람 없이 내용만 */}
          </span>
        </button>
      ))}
    </div>
  );
}
