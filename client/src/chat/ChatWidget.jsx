import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { useChatWidget } from './useChatWidget.js';
import RoomList from './RoomList.jsx';
import ChatRoom from './ChatRoom.jsx';
import Icon from '../components/common/Icon.jsx';

// 오른쪽 아래 채팅: 말풍선 버튼 + 팝업 창 (방 목록 ↔ 대화). 휴대폰에서는 화면 전체로 열린다.
// 2026-12-08 (B안): 이모지 대신 아이콘, 버튼 색은 지금 인디고 그대로
export default function ChatWidget() {
  const { user } = useAuth();
  const { total } = useUnread();
  const { phase, isOpen, roomId, open, close, finishClose, showRoom, showList } = useChatWidget();
  const [adding, setAdding] = useState(false); // 헤더 ＋ → 방 목록 위 새 단체 채팅 이름 칸 (2026-12-21)

  // 창 바깥을 누르면 닫기 (2026-12-21). 누르기 시작한 곳과 뗀 곳이 둘 다 바깥일 때만 —
  //   글자를 고르다 바깥에서 손을 떼도 안 닫힘. click 이라 드라이브 파일을 채팅으로 끌어다 놓는 동안에도 안 닫힘 (드래그는 click 이 안 생김)
  //   창에서 띄운 메뉴 · 대화상자 · 프로필 카드(body 에 따로 그림)와 알림, 말풍선 버튼은 "안"으로 침
  const downOutside = useRef(false);
  useEffect(() => {
    if (!isOpen) return undefined;
    const inside = (target) =>
      !(target instanceof Element) ||
      Boolean(target.closest('.chat-widget, .chat-fab, .dialog-backdrop, [role="dialog"], [role="menu"], .toasts'));
    const onDown = (e) => {
      downOutside.current = !inside(e.target);
    };
    const onClick = (e) => {
      if (downOutside.current && !inside(e.target)) close();
      downOutside.current = false;
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick, true);
    };
  }, [isOpen, close]);
  if (!user) return null;

  return (
    <>
      {phase !== 'closed' && (
        <section
          className={`chat-widget ${phase === 'closing' ? 'closing' : ''}`}
          aria-label="채팅"
          onAnimationEnd={(e) => e.target === e.currentTarget && phase === 'closing' && finishClose()}
        >
          {roomId ? (
            <ChatRoom key={roomId} id={roomId} onBack={showList} onMinimize={close} />
          ) : (
            <>
              <header className="widget-header">
                <h2>
                  <Icon name="chat" size={20} className="widget-title-icon" /> 채팅
                </h2>
                <span className="widget-header-actions">
                  <button
                    type="button"
                    className={`widget-icon-button ${adding ? 'on' : ''}`}
                    onClick={() => setAdding((v) => !v)}
                    aria-label="새 단체 채팅"
                    title="새 단체 채팅"
                    aria-expanded={adding}
                  >
                    <Icon name="plus" size={20} />
                  </button>
                  <button type="button" className="widget-icon-button" onClick={close} aria-label="채팅 창 내리기" title="창 내리기">
                    <Icon name="minus" size={20} />
                  </button>
                </span>
              </header>
              <RoomList
                onSelect={(id) => {
                  setAdding(false);
                  showRoom(id);
                }}
                adding={adding}
                onAddingChange={setAdding}
              />
            </>
          )}
        </section>
      )}

      <button
        type="button"
        className={`chat-fab ${isOpen ? 'open' : ''}`}
        onClick={() => (isOpen ? close() : open())}
        aria-label={isOpen ? '채팅 창 내리기' : `채팅 열기${total ? ` (안 읽은 메시지 ${total}개)` : ''}`}
        aria-expanded={isOpen}
      >
        <Icon name={isOpen ? 'close' : 'chat'} size={isOpen ? 24 : 28} />
        {!isOpen && total > 0 && <span className="badge-unread fab-badge">{total > 99 ? '99+' : total}</span>}
      </button>
    </>
  );
}
