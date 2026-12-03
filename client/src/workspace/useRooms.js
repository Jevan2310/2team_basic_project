import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';

// 메인 화면 왼쪽 채널 목록 데이터 (채팅 팝업의 RoomList 와 같은 규칙: 처음에 받고, 방 생김·참여 변화는 소켓으로 바로)
export function useRooms() {
  const { token, user } = useAuth();
  const { syncFromRooms } = useUnread();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(
    () =>
      api('/rooms', { token })
        .then((data) => {
          setRooms(data.rooms);
          syncFromRooms(data.rooms);
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    [token, syncFromRooms],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    const onCreated = (room) =>
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, { ...room, joined: room.type === 'direct' || room.createdBy === user.id }])); // 1:1 방은 만들 때 둘 다 참여
    const onMembers = ({ roomId, change, user: who }) =>
      setRooms((prev) =>
        prev.map((r) =>
          r.id !== roomId
            ? r
            : { ...r, memberCount: r.memberCount + (change === 'join' ? 1 : -1), joined: who.id === user.id ? change === 'join' : r.joined },
        ),
      );
    socket.on('room:created', onCreated);
    socket.on('room:members', onMembers);
    socket.on('connect', reload); // 끊긴 사이 생긴 방(1:1 등)도 보이게
    socket.on('user:updated', reload); // 1:1 방 이름은 상대 이름이라, 이름·사진이 바뀌면 다시 받는다
    return () => {
      socket.off('room:created', onCreated);
      socket.off('room:members', onMembers);
      socket.off('connect', reload);
      socket.off('user:updated', reload);
    };
  }, [user.id, reload]);

  const create = useCallback(
    async (name) => {
      const { room } = await api('/rooms', { method: 'POST', body: { name }, token });
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, { ...room, joined: true, memberCount: 1 }]));
      return room;
    },
    [token],
  );

  // 봇 1:1 방: 없으면 만들고 id 를 돌려준다
  const openBot = useCallback(async () => {
    const { room } = await api('/bot/room', { method: 'POST', token });
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [{ ...room, joined: true, memberCount: 1 }, ...prev]));
    return room.id;
  }, [token]);

  // 1:1 방: 없으면 만들고 방을 돌려준다
  const openDirect = useCallback(
    async (userId) => {
      const { room } = await api('/rooms/direct', { method: 'POST', body: { userId }, token });
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, { ...room, joined: true, memberCount: 2 }]));
      return room;
    },
    [token],
  );

  // 방에 들어가면 joined 표시 (실제 참여는 방 화면이 POST /join)
  const markJoined = useCallback((id) => setRooms((prev) => prev.map((r) => (r.id === id ? { ...r, joined: true } : r))), []);

  return { rooms, loading, error, create, openBot, openDirect, markJoined, reload };
}
