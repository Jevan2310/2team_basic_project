import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { hoverPrefetch } from '../lib/fetchCache.js';
import { prefetchRoom } from '../chat/useRoomMessages.js';
import GroupHead, { Collapse } from './GroupHead.jsx';
import Icon from '../components/common/Icon.jsx';
import NewDirectDialog from './NewDirectDialog.jsx';

// 왼쪽 메뉴의 "1:1 대화" 칸: 대화 중인 사람 목록 + ＋ 를 누르면 사람 찾기 팝업(NewDirectDialog)으로 새 대화 시작
export default function DirectList({ roomsApi }) {
  const { token } = useAuth();
  const { counts } = useUnread();
  const navigate = useNavigate();
  const { rooms, loading, openDirect } = roomsApi;
  const [picking, setPicking] = useState(false); // 새 1:1 대화 팝업이 열려 있는지
  const [open, setOpen] = useState(true); // 묶음 접기 (▾)

  const directs = rooms.filter((r) => r.type === 'direct');

  // 팝업에서 사람을 고르면: 방을 열고(없으면 만들고) 팝업을 닫은 뒤 그 방으로.
  // 실패하면 throw 를 그대로 넘겨서 팝업 안에 에러 문구를 띄운다
  const start = async (person) => {
    const room = await openDirect(person.id);
    setPicking(false);
    navigate(`/rooms/${room.id}`);
  };

  return (
    <section>
      <GroupHead title="1:1 대화" count={`${directs.length}명`} open={open} onToggle={() => setOpen((v) => !v)}>
        <button
          type="button"
          className="tt-icon-btn small"
          onClick={() => setPicking(true)}
          title="새 1:1 대화"
          aria-label="새 1:1 대화"
          aria-haspopup="dialog"
        >
          ＋
        </button>
      </GroupHead>
      {picking && <NewDirectDialog onStart={start} onClose={() => setPicking(false)} />}
      {!loading && directs.length === 0 && <p className="muted tt-side-note">＋ 를 눌러 대화를 시작해 보세요.</p>}
      <Collapse open={open}>
      {directs.map((r) => (
        <NavLink key={r.id} to={`/rooms/${r.id}`} className={({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
          <Person user={r.partner ?? { nickname: r.name }} />
          {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
        </NavLink>
      ))}
      </Collapse>
    </section>
  );
}

// 1:1 한 줄 (안 읽은 글은 굵게 하지 않고 오른쪽 숫자로만, 2026-12-16): 부서방(건물) · 단체(#) 처럼 줄 앞에 회색 사람 아이콘 (프로필 색 동그라미는 목록에서 너무 튀어서 뺌, 2026-12-16)
function Person({ user }) {
  return (
    <span className="tt-room tt-person">
      <span className="tt-room-mark" aria-hidden="true">
        <Icon name="user" size={14} />
      </span>
      {user.nickname}
      {user.department && <small>{user.department}</small>}
    </span>
  );
}
