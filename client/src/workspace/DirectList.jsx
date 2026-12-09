import { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { api } from '../lib/api.js';
import { hoverPrefetch } from '../lib/fetchCache.js';
import { prefetchRoom } from '../chat/useRoomMessages.js';
import Avatar from '../components/users/Avatar.jsx';
import GroupHead, { Collapse } from './GroupHead.jsx';

// 왼쪽 메뉴의 "1:1 대화" 칸: 대화 중인 사람 목록 + ＋ 를 누르면 사람을 찾아 새 대화 시작
export default function DirectList({ roomsApi }) {
  const { user, token } = useAuth();
  const { counts } = useUnread();
  const navigate = useNavigate();
  const { rooms, loading, openDirect } = roomsApi;
  const [picking, setPicking] = useState(false); // 사람 고르기 칸이 열려 있는지
  const [people, setPeople] = useState([]);
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true); // 묶음 접기 (▾)

  const directs = rooms.filter((r) => r.type === 'direct');

  // 사람 목록은 ＋ 를 열 때마다 새로 받는다 (새로 가입한 사람도 보이게)
  useEffect(() => {
    if (!picking) return;
    let cancelled = false;
    api('/users', { token })
      .then((d) => !cancelled && setPeople(d.users.filter((u) => u.id !== user.id)))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [picking, token, user.id]);

  // 이름이나 부서에 검색어가 들어 있는 사람만
  const word = keyword.trim().toLowerCase();
  const found = people.filter((p) => `${p.nickname} ${p.department ?? ''}`.toLowerCase().includes(word));

  const start = async (person) => {
    setError('');
    try {
      const room = await openDirect(person.id);
      setPicking(false);
      setKeyword('');
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section>
      <GroupHead title="1:1 대화" count={`${directs.length}명`} open={open} onToggle={() => setOpen((v) => !v)}>
        <button
          type="button"
          className="tt-icon-btn small"
          onClick={() => {
            setPicking((v) => !v);
            setOpen(true);
          }}
          title="새 1:1 대화"
          aria-label="새 1:1 대화"
          aria-expanded={picking}
        >
          ＋
        </button>
      </GroupHead>
      {error && <p className="form-error tt-side-error">{error}</p>}
      {picking && (
        <>
          <div className="tt-add">
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="이름·부서로 찾기" autoFocus aria-label="대화할 사람 찾기" />
          </div>
          <div className="tt-direct-pick">
            {found.map((p) => (
              <button key={p.id} type="button" className="tt-nav" onClick={() => start(p)}>
                <Person user={p} />
              </button>
            ))}
            {found.length === 0 && <p className="muted tt-side-note">찾는 사람이 없어요.</p>}
          </div>
        </>
      )}
      {!loading && !picking && directs.length === 0 && <p className="muted tt-side-note">＋ 를 눌러 대화를 시작해 보세요.</p>}
      <Collapse open={open}>
      {directs.map((r) => (
        <NavLink key={r.id} to={`/rooms/${r.id}`} className={({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
          <Person user={r.partner ?? { nickname: r.name }} strong={counts[r.id] > 0} />
          {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
        </NavLink>
      ))}
      </Collapse>
    </section>
  );
}

function Person({ user, strong }) {
  return (
    <span className={`tt-person ${strong ? 'tt-strong' : ''}`}>
      <Avatar user={user} size={24} /> {user.nickname}
      {user.department && <small>{user.department}</small>}
    </span>
  );
}
