import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import PersonRow from '../components/users/PersonRow.jsx';
import FileCard from '../components/messages/FileCard.jsx';
import FolderCard from '../components/messages/FolderCard.jsx';
import WorkCard from '../components/messages/WorkCard.jsx';

// 메인 화면 오른쪽 "정보" 탭 (TeamTalk 시안의 오른쪽 패널): 참여자 + 이 방에 공유된 파일·폴더·업무 카드 (최근 50개 안에서)
export default function RoomInfo({ roomId }) {
  const { token } = useAuth();
  const [members, setMembers] = useState([]);
  const [shared, setShared] = useState([]);

  const load = useCallback(() => {
    Promise.all([api(`/rooms/${roomId}`, { token }), api(`/rooms/${roomId}/messages`, { token })])
      .then(([detail, history]) => {
        setMembers(detail.members);
        setShared(history.messages.filter((m) => ['file', 'folder', 'card'].includes(m.type) && !m.deletedAt).reverse());
      })
      .catch(() => {});
  }, [roomId, token]);
  useEffect(() => {
    load();
  }, [load]);

  // 이 방에 새 카드가 오거나 참여자가 바뀌면 다시
  useEffect(() => {
    const onNew = (m) => m.roomId === roomId && ['file', 'folder', 'card'].includes(m.type) && load();
    const onMembers = ({ roomId: id }) => id === roomId && load();
    socket.on('message:new', onNew);
    socket.on('room:members', onMembers);
    return () => {
      socket.off('message:new', onNew);
      socket.off('room:members', onMembers);
    };
  }, [roomId, load]);

  return (
    <div className="room-info">
      <h3>참여자 {members.length}</h3>
      <div className="person-list ri-people">
        {members.map((m) => (
          <PersonRow key={m.id} user={m} size={28} />
        ))}
      </div>
      <h3>공유된 자료 {shared.length}</h3>
      {shared.length === 0 && <p className="muted ri-empty">아직 공유된 파일·폴더·카드가 없어요. 📁 드라이브 탭에서 끌어다 놓아 보세요.</p>}
      <div className="ri-shared">
        {shared.map((m) =>
          m.type === 'file' ? (
            <FileCard key={m.id} fileId={m.metadata?.fileId} />
          ) : m.type === 'folder' ? (
            <FolderCard key={m.id} folderId={m.metadata?.folderId} />
          ) : (
            <WorkCard key={m.id} card={m.metadata} />
          ),
        )}
      </div>
    </div>
  );
}
