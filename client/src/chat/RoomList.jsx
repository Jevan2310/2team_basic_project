import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { fetchRooms } from '../lib/roomsFetch.js';
import { useAuth } from '../auth/useAuth.js';
import { cleanName } from './roomTitle.js';
import Icon from '../components/common/Icon.jsx';

// "전체 공지" 방은 공지 메뉴와 겹쳐서 목록에서 숨긴다 (메인 채팅 왼쪽 목록과 같게, 2026-12-07 점검. DB 의 방은 그대로)
const NOTICE_CHANNEL = '전체 공지';
import { useUnread } from '../notifications/useUnread.js';

// 채팅방 목록 (채팅 팝업 첫 화면). 방을 누르면 onSelect(방 id)
export default function RoomList({ onSelect }) {
  const { token, user } = useAuth();
  const { counts, syncFromRooms } = useUnread();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  // 처음 열 때 방 목록 받기
  useEffect(() => {
    fetchRooms(token)
      .then((data) => {
        setRooms(data.rooms);
        syncFromRooms(data.rooms); // 안 읽은 개수도 최신으로
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, syncFromRooms]);

  // 다른 사람이 방을 만들거나 들어오고 나가면 목록을 바로 고친다
  useEffect(() => {
    const onCreated = (room) => {
      setRooms((prev) =>
        prev.some((r) => r.id === room.id)
          ? prev
          : [...prev, { ...room, joined: room.type === 'direct' || room.createdBy === user.id }],
      );
    };
    const onMembers = ({ roomId, change, user: who }) => {
      setRooms((prev) =>
        (change === 'leave' && who.id === user.id
          ? prev.filter((r) => !(r.id === roomId && r.type === 'direct')) // 내가 나간 1:1 방은 목록에서 사라짐
          : prev
        ).map((r) =>
          r.id !== roomId
            ? r
            : {
                ...r,
                memberCount: r.memberCount + (change === 'join' ? 1 : -1),
                joined: who.id === user.id ? change === 'join' : r.joined,
              },
        ),
      );
    };
    // 단체 채팅이 삭제됨 → 목록에서 뺀다
    const onDeleted = ({ roomId }) => setRooms((prev) => prev.filter((r) => r.id !== roomId));
    socket.on('room:created', onCreated);
    socket.on('room:deleted', onDeleted);
    socket.on('room:members', onMembers);
    return () => {
      socket.off('room:created', onCreated);
      socket.off('room:deleted', onDeleted);
      socket.off('room:members', onMembers);
    };
  }, [user.id]);

  // 봇 1:1 방 (12단계): 아직 없으면 맨 위에 "봇에게 묻기" 버튼 → 누르면 만들고 들어감
  const hasBotRoom = rooms.some((r) => r.type === 'bot');
  const shown = rooms.filter((r) => !(r.type === 'group' && cleanName(r.name) === NOTICE_CHANNEL));
  const [openingBot, setOpeningBot] = useState(false);
  const openBotRoom = async () => {
    setOpeningBot(true);
    setError('');
    try {
      const { room } = await api('/bot/room', { method: 'POST', token });
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [{ ...room, joined: true, memberCount: 1 }, ...prev]));
      onSelect(room.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setOpeningBot(false);
    }
  };

  const onCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    setError('');
    try {
      const { room } = await api('/rooms', { method: 'POST', body: { name }, token });
      setNewName('');
      onSelect(room.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="sidebar">
      <form className="room-create" onSubmit={onCreate}>
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="새 단체 채팅 이름"
          maxLength={30}
          aria-label="새 단체 채팅 이름"
        />
        <button type="submit" disabled={creating || !newName.trim()}>만들기</button>
      </form>
      {error && <p className="form-error sidebar-error">{error}</p>}

      {!loading && !hasBotRoom && (
        <button type="button" className="room-item bot-room-start" onClick={openBotRoom} disabled={openingBot}>
          <span className="room-name room-name-icon"><Icon name="cpu-bot" size={20} /> 봇에게 묻기</span>
          <span className="room-meta">드라이브 문서에서 찾아 답해요</span>
        </button>
      )}

      {loading ? (
        <p className="muted sidebar-empty">불러오는 중…</p>
      ) : shown.length === 0 ? (
        <p className="muted sidebar-empty">아직 채팅방이 없어요. 첫 방을 만들어 보세요.</p>
      ) : (
        <ul className="room-list">
          {shown.map((room) => (
            <li key={room.id}>
              <button type="button" className="room-item" onClick={() => onSelect(room.id)}>
                <span className="room-name">{cleanName(room.name)}</span>
                <span className="room-meta">
                  {counts[room.id] > 0 && <span className="badge-unread">{counts[room.id] > 99 ? '99+' : counts[room.id]}</span>}
                  {room.type === 'bot' ? (
                    <span>나만 보는 방</span>
                  ) : room.type === 'direct' ? (
                    <span>1:1 대화</span>
                  ) : (
                    <>
                      {room.joined && <span className="badge-joined">참여 중</span>}
                      <span>{room.memberCount}명</span>
                    </>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
