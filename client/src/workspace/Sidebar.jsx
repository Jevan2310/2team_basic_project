import { useEffect, useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { api } from '../lib/api.js';
import Avatar from '../components/users/Avatar.jsx';
import { STATUSES, useDemo } from './demoData.js';
import { MENUS } from './menus.js';

// 메인 화면 왼쪽 (TeamTalk 시안 구조): 워크스페이스 · 검색 · 바로가기 · 채널 · 1:1 대화 · 내 프로필
// ✅ 진짜로 동작: 채널 목록·만들기·안 읽은 수, AI 봇, 드라이브·편집기
// 시연: 업무 메뉴(공지·결재·회의실·캘린더·주간보고·요청)는 예시 데이터, 검색·1:1·상태는 화면만
export default function Sidebar({ roomsApi, onProto, open, onClose }) {
  const { user, token } = useAuth();
  const { counts } = useUnread();
  const demo = useDemo();
  const navigate = useNavigate();
  const { rooms, loading, create, openBot } = roomsApi;
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [people, setPeople] = useState([]);

  useEffect(() => {
    api('/users', { token })
      .then((d) => setPeople(d.users.filter((u) => u.id !== user.id).slice(0, 4)))
      .catch(() => {});
  }, [token, user.id]);

  const channels = rooms.filter((r) => r.type !== 'bot');
  const joined = channels.filter((r) => r.joined);
  const others = channels.filter((r) => !r.joined);
  const botRoom = rooms.find((r) => r.type === 'bot');

  const badge = {
    notice: demo.state.notices.filter((n) => !n.mine).length,
    approval: demo.state.approvals.filter((a) => a.box === 'todo' && a.status === '진행').length,
  };

  const onCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setError('');
    try {
      const room = await create(name);
      setNewName('');
      setAdding(false);
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const goBot = async () => {
    try {
      navigate(`/rooms/${botRoom?.id ?? (await openBot())}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const link = ({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`;
  const status = STATUSES.find((s) => s.id === demo.state.status) ?? STATUSES[0];

  return (
    <aside className={`tt-sidebar ${open ? 'open' : ''}`} onClick={(e) => e.target.closest('a,button.tt-nav') && onClose()}>
      <div className="tt-ws">
        <span className="tt-ws-logo">T</span>
        <span className="tt-ws-name">
          TeamTalk
          <small>사내 협업 메신저</small>
        </span>
        <button type="button" className="tt-icon-btn" onClick={() => onProto('알림 센터')} title="알림 센터">🔔</button>
      </div>
      <button type="button" className="tt-search" onClick={() => onProto('전체 검색 (메시지 · 사람 · 파일)')}>
        🔍 메시지, 사람, 파일 검색
      </button>

      <nav className="tt-nav-scroll">
        <section>
          <NavLink to="/" end className={link}>
            <span>🏠 오늘</span>
          </NavLink>
          <button type="button" className="tt-nav" onClick={goBot}>
            <span>🤖 AI 봇</span>
            {botRoom && counts[botRoom.id] > 0 && <span className="badge-unread">{counts[botRoom.id]}</span>}
          </button>
          <Link to="/drive" className="tt-nav">
            <span>📁 드라이브 · 편집기</span>
            <span className="tt-nav-go">↗</span>
          </Link>
        </section>

        <section>
          <h3>업무</h3>
          {MENUS.map((m) => (
            <NavLink key={m.key} to={`/w/${m.key}`} className={link}>
              <span>
                {m.icon} {m.label}
              </span>
              {badge[m.key] > 0 && <span className="tt-count">{badge[m.key]}</span>}
            </NavLink>
          ))}
        </section>

        <section>
          <h3>
            채널
            <button type="button" className="tt-icon-btn small" onClick={() => setAdding((v) => !v)} title="채널 만들기" aria-expanded={adding}>＋</button>
          </h3>
          {adding && (
            <form className="tt-add" onSubmit={onCreate}>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="새 채널 이름" maxLength={30} autoFocus aria-label="새 채널 이름" />
              <button type="submit" disabled={!newName.trim()}>만들기</button>
            </form>
          )}
          {error && <p className="form-error tt-side-error">{error}</p>}
          {loading && <p className="muted tt-side-note">불러오는 중…</p>}
          {joined.map((r) => (
            <NavLink key={r.id} to={`/rooms/${r.id}`} className={link}>
              <span className={counts[r.id] > 0 ? 'tt-strong' : ''}># {r.name}</span>
              {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
            </NavLink>
          ))}
          {others.length > 0 && (
            <>
              <button type="button" className="tt-nav tt-more" onClick={() => setShowOthers((v) => !v)} aria-expanded={showOthers}>
                <span>{showOthers ? '▾' : '▸'} 참여할 수 있는 채널 {others.length}</span>
              </button>
              {showOthers &&
                others.map((r) => (
                  <NavLink key={r.id} to={`/rooms/${r.id}`} className={link}>
                    <span className="muted"># {r.name}</span>
                    <span className="tt-nav-go">👥 {r.memberCount}</span>
                  </NavLink>
                ))}
            </>
          )}
        </section>

        <section>
          <h3>
            1:1 대화 <span className="tt-soon">SOON</span>
          </h3>
          {people.map((p) => (
            <button key={p.id} type="button" className="tt-nav" onClick={() => onProto(`${p.nickname}님과 1:1 대화`)}>
              <span className="tt-person">
                <Avatar user={p} size={20} /> {p.nickname}
                {p.department && <small>{p.department}</small>}
              </span>
            </button>
          ))}
        </section>
      </nav>

      <div className="tt-me">
        <Link to="/profile" title="내 프로필">
          <Avatar user={user} size={32} />
        </Link>
        <span className="tt-me-text">
          <strong>{user.nickname}</strong>
          <label className="tt-status" title="상태 (시연)">
            <span className="tt-dot" style={{ background: status.dot }} />
            <select value={status.id} onChange={(e) => demo.setState((s) => ({ ...s, status: e.target.value }))} aria-label="내 상태">
              {STATUSES.map((s) => (
                <option key={s.id}>{s.id}</option>
              ))}
            </select>
            {user.department && <small>· {user.department}</small>}
          </label>
        </span>
      </div>
    </aside>
  );
}
