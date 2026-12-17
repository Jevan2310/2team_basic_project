import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import MessageItem from './MessageItem.jsx';
import MessageMenu from './MessageMenu.jsx';

const dateOf = (createdAt) => createdAt?.slice(0, 10) ?? '';
const minutesOf = (createdAt) => (createdAt ? new Date(createdAt.replace(' ', 'T')).getTime() / 60000 : 0);

// 같은 사람이 이어서 보낸 글(같은 날, 5분 이내)은 프로필·이름을 한 번만 보여 준다 (텔레그램·디스코드처럼)
// 사람(과 봇)이 보낸 말풍선 메시지 (글·파일 카드·폴더 카드·업무 카드·봇 답). 시스템 안내는 빠짐
// 여기 있어야 내가 보낸 것이 오른쪽에 보이고 삭제 메뉴가 나온다
const PERSON_TYPES = ['text', 'file', 'folder', 'card', 'bot'];
const fromPerson = (m) => PERSON_TYPES.includes(m?.type);

function isContinued(m, prev) {
  return (
    fromPerson(prev) &&
    fromPerson(m) &&
    prev.user?.id === m.user?.id &&
    dateOf(prev.createdAt) === dateOf(m.createdAt) &&
    minutesOf(m.createdAt) - minutesOf(prev.createdAt) <= 5
  );
}

// 말풍선 옆 시간: 같은 사람이 같은 분(시:분)에 이어 보낸 글은 묶음의 마지막 글에만 (2026-12-16)
// - 전송 중 · 실패한 글은 늘 보여 줌 ("전송 중" 글자가 시간 자리에 나오므로)
// - 다음 글이 전송에 실패한 글이면 그건 아직 안 보내진 글이라 묶음으로 치지 않음 → 이 글에 시간을 남김
const minuteOf = (createdAt) => createdAt?.slice(0, 16) ?? ''; // 'YYYY-MM-DD HH:MM'
function showsTime(m, next) {
  if (m.pending || !next || next.failed) return true;
  return !(isContinued(next, m) && minuteOf(next.createdAt) === minuteOf(m.createdAt));
}

// 메시지 목록 + 스크롤 관리
// - 새 메시지: 맨 아래를 보고 있었거나 내가 보낸 거면 맨 아래로
// - 이전 대화 불러오기: 보던 위치 그대로 유지
// - 수정·반응처럼 메시지가 바뀌기만 했으면: 스크롤을 건드리지 않음 (맨 아래를 보고 있었으면 맨 아래 유지)
// newAfterId: 방에 들어올 때 받은 마지막 메시지 id. 이보다 뒤에 온 것만 "새 메시지" 효과 (처음 화면·이전 대화는 효과 없음)
// readAtEntry: 들어오기 전 내 책갈피(마지막으로 읽은 메시지 id) → 그 뒤 첫 남의 글 앞에 "여기까지 읽었어요" 선 (ch3, 2026-12-08)
//   들어오면 선이 보이게 그 자리로 내려가고, 직접 아래 끝까지 스크롤하거나 내가 글을 보내면 사라진다
export default function MessageList({ messages, newAfterId, hasMore, loadingOlder, onLoadOlder, unreadCountOf, readAtEntry, ctx }) {
  const { myId } = ctx;
  const boxRef = useRef(null);
  const lineRef = useRef(null);
  const jumpedAt = useRef(0);
  // 선 자리: undefined = 아직 안 정함, null = 없음, 숫자 = 이 메시지 앞에 선
  // 기억해 둔 화면이 아니라 서버에서 방 정보·최근 대화를 받은 뒤(readAtEntry 가 정해짐)에 한 번만 정한다
  // 들어온 뒤에 온 글(newAfterId 보다 뒤)은 지금 보고 있는 것이라 빼고, 내 글도 뺀다
  const [readLineBefore, setReadLineBefore] = useState(undefined);
  if (readLineBefore === undefined && readAtEntry !== undefined) {
    const first = readAtEntry ? messages.find((m) => m.id > readAtEntry && m.id <= (newAfterId ?? Infinity) && fromPerson(m) && m.user?.id !== myId && !m.pending) : null;
    setReadLineBefore(first?.id ?? null);
  }
  // 내가 글을 보내면 다 읽은 것
  const last = messages.at(-1);
  if (readLineBefore && last && last.user?.id === myId && last.id > readLineBefore && !last.pending) setReadLineBefore(null);
  const prev = useRef({ firstId: null, lastId: null, scrollHeight: 0, nearBottom: true });
  const [menu, setMenu] = useState(null); // 열린 메시지 메뉴 { messageId, anchor }
  const [editingId, setEditingId] = useState(null); // 수정 중인 메시지
  const closeMenu = () => setMenu(null);
  const itemCtx = {
    ...ctx,
    onOpenMenu: (message, anchor) => setMenu({ messageId: message.id, anchor }),
    onCloseMenu: closeMenu,
    onStartEdit: setEditingId,
  };
  const menuMessage = menu && messages.find((m) => m.id === menu.messageId && !m.deletedAt);

  // 메뉴가 열려 있을 때 닫는 경우: 메뉴 밖을 누름, Esc, 목록 스크롤, 창 크기 바뀜
  // (손가락으로 같은 말풍선을 다시 누르면 그 말풍선이 닫기를 처리)
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e) => {
      if (e.target.closest?.('.msg-menu')) return;
      if (e.pointerType !== 'mouse' && e.target.closest?.('.msg-selected')) return;
      setMenu(null);
    };
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      setMenu(null);
      // 말풍선에 남은 포커스 테두리가 "아직 선택됨"처럼 보이지 않게
      if (document.activeElement?.classList.contains('msg-bubble')) document.activeElement.blur();
    };
    const box = boxRef.current;
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    box?.addEventListener('scroll', closeMenu, { passive: true });
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      box?.removeEventListener('scroll', closeMenu);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || messages.length === 0) return;
    const first = messages[0];
    const last = messages[messages.length - 1];
    const p = prev.current;

    if (first.id === p.firstId && last.id === p.lastId) {
      // 목록은 그대로, 내용만 바뀜 (수정·삭제·반응)
      if (p.nearBottom) box.scrollTop = box.scrollHeight;
    } else if (p.firstId !== null && first.id < p.firstId && last.id === p.lastId) {
      // 위쪽에 이전 메시지가 붙었음 → 늘어난 높이만큼 내려서 보던 곳 유지
      box.scrollTop += box.scrollHeight - p.scrollHeight;
    } else if (p.lastId === null || p.nearBottom || last.user?.id === myId) {
      box.scrollTop = box.scrollHeight;
    }
    prev.current = { ...p, firstId: first.id, lastId: last.id, scrollHeight: box.scrollHeight };
  }, [messages, myId]);

  // 늦게 커지는 메시지·작아지는 목록 칸 대비: 파일·폴더·업무 카드는 내용을 따로 불러와서, 위에서 맨 아래로 내린 "뒤에" 높이가 늘어난다.
  // 그러면 맨 아래 카드가 잘린 채로 멈춰 있었다 → 메시지 높이가 바뀌는 걸 지켜보다가,
  // 맨 아래를 보고 있던 중이면 늘어난 만큼 다시 맨 아래로 맞춘다 (위쪽 대화를 읽는 중이면 건드리지 않음).
  const resizeRef = useRef(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (prev.current.nearBottom) box.scrollTop = box.scrollHeight;
      prev.current.scrollHeight = box.scrollHeight;
    });
    // 목록 칸 자체가 작아질 때도 같다 (아래에 "입력 중"·안내 줄이 생기거나 창 크기가 바뀜)
    observer.observe(box);
    resizeRef.current = observer;
    return () => {
      observer.disconnect();
      resizeRef.current = null;
    };
  }, []);
  // 메시지가 늘 때마다 새로 생긴 줄도 지켜보게 (이미 보고 있는 줄을 다시 넣어도 괜찮음)
  useEffect(() => {
    const box = boxRef.current;
    const observer = resizeRef.current;
    if (!box || !observer) return;
    for (const row of box.children) observer.observe(row);
  }, [messages]);

  // 선이 처음 생기면 그 자리로 (선이 화면 위쪽에 오게). 맨 아래로 내린 다음에 실행된다
  const hasLine = Boolean(readLineBefore);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const line = lineRef.current;
    if (!hasLine || !box || !line) return;
    box.scrollTop = Math.max(0, box.scrollTop + line.getBoundingClientRect().top - box.getBoundingClientRect().top - 24);
    jumpedAt.current = Date.now();
    prev.current.nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  }, [hasLine]);

  const onScroll = () => {
    const box = boxRef.current;
    const gap = box.scrollHeight - box.scrollTop - box.clientHeight;
    prev.current.nearBottom = gap < 80;
    prev.current.scrollHeight = box.scrollHeight;
    // 직접 아래 끝까지 읽으면 선을 지운다 (선 자리로 옮긴 직후 생기는 스크롤은 빼고)
    if (readLineBefore && gap < 4 && Date.now() - jumpedAt.current > 600) setReadLineBefore(null);
  };

  return (
    <div className="msg-list" ref={boxRef} onScroll={onScroll}>
      {hasMore && (
        <button type="button" className="load-older" onClick={onLoadOlder} disabled={loadingOlder}>
          {loadingOlder ? '불러오는 중…' : '이전 대화 더 보기'}
        </button>
      )}
      {messages.length === 0 && <p className="muted center">첫 메시지를 보내 보세요.</p>}
      {messages.map((m, i) => (
        <div key={m.id} className={newAfterId !== null && m.id > newAfterId ? 'msg-enter' : undefined}>
          {dateOf(m.createdAt) !== dateOf(messages[i - 1]?.createdAt) && (
            <div className="msg-date">{dateOf(m.createdAt)}</div>
          )}
          {m.id === readLineBefore && (
            <div className="msg-read-line" ref={lineRef} role="separator">
              <span>여기까지 읽었어요</span>
            </div>
          )}
          <MessageItem
            message={m}
            continued={isContinued(m, messages[i - 1])}
            showTime={showsTime(m, messages[i + 1])}
            mine={fromPerson(m) && m.user?.id === myId}
            unread={m.deletedAt || m.pending ? 0 : (unreadCountOf?.(m) ?? 0)} // 보내는 중인 글은 아직 숫자 없음
            selected={menu?.messageId === m.id}
            editing={editingId === m.id}
            ctx={itemCtx}
          />
        </div>
      ))}
      {menuMessage && (
        <MessageMenu
          key={menu.messageId}
          message={menuMessage}
          mine={menuMessage.user?.id === myId}
          anchor={menu.anchor}
          onClose={closeMenu}
          ctx={itemCtx}
        />
      )}
    </div>
  );
}
