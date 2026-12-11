import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Avatar from '../components/users/Avatar.jsx';
import Icon from '../components/common/Icon.jsx';
import Logo from '../components/common/Logo.jsx';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { isAdmin } from '../lib/roles.js';

// 관리자: 처리 안 한 비밀번호 찾기 요청 수 (아이콘 줄 🔒 위 빨간 숫자, 2026-12-09).
// 처음에 한 번 묻고, 그 뒤로는 서버가 요청이 생기거나 처리될 때 보내는 'admin:resets' { count } 로 맞춘다. 관리자가 아니면 늘 0
function useResetRequestCount(user, token) {
  const admin = isAdmin(user);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    api('/admin/password-resets/count', { token })
      .then((d) => !cancelled && setCount(d.count))
      .catch(() => {}); // 숫자는 보조 정보라 실패해도 조용히
    const onCount = (d) => setCount(Number(d?.count ?? 0));
    socket.on('admin:resets', onCount);
    return () => {
      cancelled = true;
      socket.off('admin:resets', onCount);
    };
  }, [admin, token]);
  return admin ? count : 0;
}

// 맨 왼쪽 아이콘 줄 (피그마 시안의 Slim App Sidebar): 오늘 · 채팅(팀 채팅방) · 업무 · 캘린더 · 조직도 · 드라이브 / 상태 · 로그아웃 · 프로필. 예전 위쪽 메뉴(메신저 · 드라이브 · 상태 · 프로필 · 로그아웃)를 옮겨 왔다.
// onClickCapture: 저장 안 한 편집 탭이 있을 때 드라이브를 떠나면 한 번 묻기 (App.jsx 의 guardLeave)
export default function AppRail({ onClickCapture }) {
  const { user, token, logout } = useAuth();
  const resetCount = useResetRequestCount(user, token);
  const { pathname } = useLocation();
  const item = ({ isActive }) => `rail-btn ${isActive ? 'active' : ''}`;
  // 업무 메뉴는 /w/* 전체 (캘린더·조직도는 따로 버튼이 있어서 뺌)
  const chatActive = pathname === '/chat' || pathname.startsWith('/rooms/');
  const workActive = pathname.startsWith('/w/') && pathname !== '/w/calendar' && pathname !== '/w/org';

  return (
    <nav className="app-rail" aria-label="주 메뉴" onClickCapture={onClickCapture}>
      <div className="rail-top">
        <Link to="/" className="rail-logo" aria-label="TAVO 처음으로"><Logo size={32} text={false} /></Link>
        <div className="rail-group">
          <NavLink to="/" end className={item} title="오늘" aria-label="오늘">
            <Icon name="home" />
          </NavLink>
          <NavLink to="/chat" className={() => item({ isActive: chatActive })} title="채팅 (팀 채팅방)" aria-label="채팅">
            <Icon name="chat" className="rail-drawn" />
          </NavLink>
          <NavLink to="/w/approval" className={() => item({ isActive: workActive })} title="업무 메뉴" aria-label="업무 메뉴">
            <Icon name="file-text" className="rail-drawn" />
          </NavLink>
          <NavLink to="/w/calendar" className={item} title="캘린더" aria-label="캘린더">
            <Icon name="calendar" />
          </NavLink>
          <NavLink to="/w/org" className={item} title="조직도" aria-label="조직도">
            <Icon name="org" className="rail-drawn" />
          </NavLink>
          <NavLink to="/drive" className={item} title="드라이브 · 편집기" aria-label="드라이브 · 편집기">
            <Icon name="folder" className="rail-drawn" />
          </NavLink>
        </div>
      </div>
      <div className="rail-group rail-bottom">
        {/* 관리자 페이지: 관리자 이상에게만 (빨간 숫자 = 비밀번호 찾기 요청) */}
        {isAdmin(user) && (
          <NavLink to={resetCount ? '/admin/accounts' : '/admin'} className={item} title={resetCount ? `관리자 페이지 — 비밀번호 찾기 요청 ${resetCount}건` : '관리자 페이지'} aria-label={resetCount ? `관리자 페이지, 비밀번호 찾기 요청 ${resetCount}건` : '관리자 페이지'}>
            <Icon name="lock" className="rail-drawn" />
            {resetCount > 0 && <span className="rail-badge" aria-hidden="true">{resetCount > 9 ? '9+' : resetCount}</span>}
          </NavLink>
        )}
        <NavLink to="/status" className={item} title="상태" aria-label="상태">
          <Icon name="gear" />
        </NavLink>
        <button type="button" className="rail-btn" onClick={logout} title="로그아웃" aria-label="로그아웃">
          <Icon name="sign-out" className="rail-drawn" />
        </button>
        <Link to="/profile" className="rail-me" title={`내 프로필 — ${user.nickname}${user.department ? ` · ${user.department}` : ''}`} aria-label="내 프로필">
          <Avatar user={user} size={40} />
        </Link>
      </div>
    </nav>
  );
}
