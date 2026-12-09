import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fetchRooms } from '../lib/roomsFetch.js';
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

  // fresh: 방이 바뀐 걸 알고 다시 받을 때 (처음엔 다른 곳과 요청 하나를 같이 씀)
  const reload = useCallback(
    (fresh = false) =>
      fetchRooms(token, { fresh: fresh === true })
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
  const reloadFresh = useCallback(() => reload(true), [reload]);

  useEffect(() => {
    const onCreated = (room) =>
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, { ...room, joined: room.type === 'direct' || room.createdBy === user.id }])); // 1:1 방은 만들 때 둘 다 참여
    const onMembers = ({ roomId, change, user: who }) =>
      setRooms((prev) =>
        (change === 'leave' && who.id === user.id
          ? prev.filter((r) => !(r.id === roomId && r.type === 'direct')) // 내가 나간 1:1 방은 목록에서 사라짐 (대화는 서버에 남음)
          : prev
        ).map((r) =>
          r.id !== roomId
            ? r
            : { ...r, memberCount: r.memberCount + (change === 'join' ? 1 : -1), joined: who.id === user.id ? change === 'join' : r.joined },
        ),
      );
    // 단체 채팅이 삭제됨 → 목록에서 뺀다
    const onDeleted = ({ roomId }) => setRooms((prev) => prev.filter((r) => r.id !== roomId));
    socket.on('room:created', onCreated);
    socket.on('room:deleted', onDeleted);
    socket.on('room:members', onMembers);
    socket.io.on('reconnect', reloadFresh); // 끊긴 사이 생긴 방(1:1 등)도 보이게 (첫 연결 때는 안 함)
    socket.on('user:updated', reloadFresh); // 1:1 방 이름은 상대 이름이라, 이름·사진이 바뀌면 다시 받는다
    return () => {
      socket.off('room:created', onCreated);
      socket.off('room:deleted', onDeleted);
      socket.off('room:members', onMembers);
      socket.io.off('reconnect', reloadFresh);
      socket.off('user:updated', reloadFresh);
    };
  }, [user.id, reloadFresh]);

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
