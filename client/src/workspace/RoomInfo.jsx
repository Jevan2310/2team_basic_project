import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import Avatar from '../components/users/Avatar.jsx';
import { useProfileCard } from '../components/users/useProfileCard.js';
import FileCard from '../components/messages/FileCard.jsx';
import FolderCard from '../components/messages/FolderCard.jsx';
import WorkCard from '../components/messages/WorkCard.jsx';

const SHARED_TYPES = ['file', 'folder', 'card'];
const dateOf = (createdAt) => createdAt?.slice(0, 10) ?? '';
const timeOf = (createdAt) => createdAt?.slice(11, 16) ?? ''; // "2026-11-27 13:19:58" → "13:19"

// 오른쪽 패널 데이터: 참여자 + 이 방에 공유된 파일·폴더·업무 카드 (최근 50개 안에서, 새것부터)
// 새 카드가 오거나 참여자가 바뀌면 다시 받는다. "정보" 탭과 "최근 공유" 탭이 같이 쓴다
function useRoomPanelData(roomId) {
  const { token } = useAuth();
  const [members, setMembers] = useState([]);
  const [shared, setShared] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(() => {
    Promise.all([api(`/rooms/${roomId}`, { token }), api(`/rooms/${roomId}/messages`, { token })])
      .then(([detail, history]) => {
        setMembers(detail.members);
        setShared(history.messages.filter((m) => SHARED_TYPES.includes(m.type) && !m.deletedAt).reverse());
        setLoaded(true);
      })
      .catch(() => {});
  }, [roomId, token]);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onNew = (m) => m.roomId === roomId && SHARED_TYPES.includes(m.type) && load();
    const onUpdated = (m) => m.roomId === roomId && SHARED_TYPES.includes(m.type) && load(); // 지운 카드는 빠지게
    const onMembers = ({ roomId: id }) => id === roomId && load();
    socket.on('message:new', onNew);
    socket.on('message:updated', onUpdated);
    socket.on('room:members', onMembers);
    return () => {
      socket.off('message:new', onNew);
      socket.off('message:updated', onUpdated);
      socket.off('room:members', onMembers);
    };
  }, [roomId, load]);

  return { members, shared, loaded };
}

function SharedCard({ m }) {
  if (m.type === 'file') return <FileCard fileId={m.metadata?.fileId} />;
  if (m.type === 'folder') return <FolderCard folderId={m.metadata?.folderId} />;
  return <WorkCard card={m.metadata} />;
}

// 메인 화면 오른쪽 "참여자" 탭 (2026-12-09 "정보" → "참여자"): 참여자 목록 (공유된 자료는 "최근 공유" 탭으로 옮김, 2026-12-08 ch1)
// 2026-12-16 다시 그림: 작은 사진 + 이름(굵게) · "나" 표시 / 아래 부서 · 직책(작은 회색). 나를 맨 위로. 누르면 프로필 카드
export default function RoomInfo({ roomId }) {
  const { members, loaded } = useRoomPanelData(roomId);
  const { user: me } = useAuth();
  const openProfile = useProfileCard();
  const sorted = [...members].sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.nickname.localeCompare(b.nickname, 'ko')));
  return (
    <div className="room-info ri">
      <p className="ri-count">{loaded ? `${members.length}명 참여 중` : '불러오는 중…'}</p>
      <ul className="ri-members">
        {sorted.map((m) => {
          const sub = [m.department, m.title ?? m.position].filter(Boolean).join(' · ');
          return (
            <li key={m.id}>
              <button type="button" className="ri-member" onClick={(e) => openProfile?.(m, e.currentTarget)} disabled={!openProfile || m.role === 'bot'} title={`${m.nickname} 프로필 보기`}>
                <Avatar user={m} size={32} />
                <span className="ri-who">
                  <span className="ri-name">
                    {m.nickname}
                    {m.id === me.id && <span className="ri-me">나</span>}
                  </span>
                  {sub && <span className="ri-sub">{sub}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 오른쪽 패널 첫 탭 "최근 공유" (B안 · 2026-12-08 ch1): 방에 공유된 파일·폴더·업무 카드를 시간순 타임라인으로 (새것이 위)
// 날짜마다 묶고, 줄마다 시각 · 올린 사람 · 카드
export function RecentShared({ roomId }) {
  const { shared, loaded } = useRoomPanelData(roomId);
  return (
    <div className="room-info rs-timeline">
      {loaded && shared.length === 0 && <p className="muted ri-empty">아직 공유된 파일·폴더·카드가 없어요. 드라이브에서 끌어다 놓아 보세요.</p>}
      <ol className="rs-list">
        {shared.map((m, i) => (
          <li key={m.id} className="rs-item">
            {dateOf(m.createdAt) !== dateOf(shared[i - 1]?.createdAt) && <h3 className="rs-date">{dateOf(m.createdAt)}</h3>}
            {/* 시각·올린 사람·카드 묶음 (2026-12-14): 왼쪽 세로선은 이 묶음에만 그림 → 날짜 제목 위로는 선이 안 지나감 */}
            <div className="rs-entry">
              <div className="rs-meta">
                <time dateTime={m.createdAt}>{timeOf(m.createdAt)}</time>
                <span>{m.user?.nickname ?? '알 수 없음'}</span>
              </div>
              <div className="rs-card">
                <SharedCard m={m} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
