import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';
import { UnreadContext } from './useUnread.js';
import { useChatWidget } from '../chat/useChatWidget.js';

const TOAST_MS = 4000;
const BASE_TITLE = 'TAVO';

// 지금 이 방을 보고 있나? (메인 화면 가운데나 채팅 팝업에 그 방이 떠 있고 탭이 화면에 보일 때)
function isViewing(activeRoomId, roomId) {
  return activeRoomId === roomId && document.visibilityState === 'visible';
}

export function UnreadProvider({ children }) {
  const { token, user } = useAuth();
  const myId = user?.id;
  const { activeRoomId } = useChatWidget();
  const activeRef = useRef(activeRoomId);
  const [counts, setCounts] = useState({}); // { 방 id: 안 읽은 개수 }
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    activeRef.current = activeRoomId;
  }, [activeRoomId]);

  // 방 목록을 받으면 개수 맞추기 (로그인할 때, 채팅 팝업의 방 목록을 열 때)
  const syncFromRooms = useCallback((rooms) => {
    setCounts(Object.fromEntries(rooms.map((r) => [r.id, r.unreadCount ?? 0])));
  }, []);

  // 로그인할 때, 그리고 끊겼다 다시 연결될 때(그사이 놓친 알림이 있을 수 있음) 서버 기준으로 다시 맞춘다
  useEffect(() => {
    if (!token) return;
    const resync = () =>
      api('/rooms', { token })
        .then((data) => syncFromRooms(data.rooms))
        .catch(() => {});
    resync();
    socket.on('connect', resync);
    return () => socket.off('connect', resync);
  }, [token, syncFromRooms]);

  const dismiss = useCallback((id) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  useEffect(() => {
    // 새 메시지 알림: 그 방을 보고 있지 않으면 개수 +1, 토스트 띄우기
    const onNotify = ({ roomId, roomName, message }) => {
      if (isViewing(activeRef.current, roomId)) return;
      setCounts((prev) => ({ ...prev, [roomId]: (prev[roomId] ?? 0) + 1 }));
      const toast = { id: message.id, roomId, roomName, author: message.user?.nickname, content: message.content };
      setToasts((prev) => [...prev.slice(-2), toast]); // 최대 3개
      setTimeout(() => dismiss(toast.id), TOAST_MS);
    };
    // 파일 알림 (11단계): 내가 볼 수 있는 폴더에 누가 파일을 올림 (서버가 볼 수 있는 사람에게만 보냄)
    const onFileAdded = ({ folder, files, by }) => {
      if (!files?.length) return;
      const first = files[0];
      const toast = {
        id: `file-${first.id}`,
        kind: 'file',
        roomName: `📁 ${folder.name}`,
        author: by?.nickname ?? '누군가',
        content: `${first.name}${files.length > 1 ? ` 외 ${files.length - 1}개` : ''}을(를) 올렸어요`,
        link: `/drive/${folder.id}?file=${first.id}`,
      };
      setToasts((prev) => [...prev.slice(-2), toast]);
      setTimeout(() => dismiss(toast.id), TOAST_MS);
    };
    // 공지 (실제): 새 공지 · 안 읽은 사람에게 다시 알림 → 누르면 그 공지로. 내가 쓴 공지는 알리지 않음
    const onNotice = (kind) => ({ id, title, must, by }) => {
      if (by?.id === myId) return;
      const toast = {
        id: `notice-${kind}-${id}-${Date.now()}`,
        kind: 'notice',
        roomName: kind === 'remind' ? `📢 ${must ? '필독 공지를 아직 안 읽었어요' : '공지를 아직 안 읽었어요'}` : `📢 ${must ? '새 필독 공지' : '새 공지'}`,
        author: by?.nickname ?? '누군가',
        content: title,
        link: `/w/notice?id=${id}`,
      };
      setToasts((prev) => [...prev.slice(-2), toast]);
      setTimeout(() => dismiss(toast.id), kind === 'remind' ? TOAST_MS * 2 : TOAST_MS);
    };
    const onNoticeNew = onNotice('new');
    const onNoticeRemind = onNotice('remind');
    // 내가(다른 탭 포함) 그 방을 읽음 → 0
    const onRead = ({ roomId }) => setCounts((prev) => ({ ...prev, [roomId]: 0 }));

    socket.on('notify:message', onNotify);
    // 방이 삭제됨 / 내가 방에서 나감 → 그 방 개수를 지운다
    const onDeleted = ({ roomId }) =>
      setCounts((prev) => {
        if (!(roomId in prev)) return prev;
        const next = { ...prev };
        delete next[roomId];
        return next;
      });
    socket.on('room:read', onRead);
    socket.on('room:deleted', onDeleted);
    const onMembers = ({ roomId, change, user: who }) => {
      if (change === 'leave' && who?.id === myId) onDeleted({ roomId });
    };
    socket.on('room:members', onMembers);
    socket.on('drive:file-added', onFileAdded);
    socket.on('notice:new', onNoticeNew);
    socket.on('notice:remind', onNoticeRemind);
    return () => {
      socket.off('notify:message', onNotify);
      socket.off('room:read', onRead);
      socket.off('room:deleted', onDeleted);
      socket.off('room:members', onMembers);
      socket.off('drive:file-added', onFileAdded);
      socket.off('notice:new', onNoticeNew);
      socket.off('notice:remind', onNoticeRemind);
    };
  }, [dismiss, myId]);

  const total = useMemo(() => Object.values(counts).reduce((a, b) => a + b, 0), [counts]);

  // 브라우저 탭 제목에 안 읽은 개수
  const shownTotal = token ? total : 0;
  useEffect(() => {
    document.title = shownTotal > 0 ? `(${shownTotal}) ${BASE_TITLE}` : BASE_TITLE;
  }, [shownTotal]);

  const value = useMemo(
    () => ({ counts: token ? counts : {}, total: token ? total : 0, toasts, dismiss, syncFromRooms }),
    [token, counts, total, toasts, dismiss, syncFromRooms],
  );
  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}
