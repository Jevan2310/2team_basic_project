import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Avatar from '../components/users/Avatar.jsx';
import Icon from '../components/common/Icon.jsx';

// 맨 왼쪽 아이콘 줄 (피그마 시안의 Slim App Sidebar). 예전 위쪽 메뉴(메신저 · 드라이브 · 상태 · 프로필 · 로그아웃)를 옮겨 왔다.
// onClickCapture: 저장 안 한 편집 탭이 있을 때 드라이브를 떠나면 한 번 묻기 (App.jsx 의 guardLeave)
export default function AppRail({ onClickCapture }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const item = ({ isActive }) => `rail-btn ${isActive ? 'active' : ''}`;
  // 업무 메뉴는 /w/* 전체 (캘린더는 따로 버튼이 있어서 뺌)
  const workActive = pathname.startsWith('/w/') && pathname !== '/w/calendar';

  return (
    <nav className="app-rail" aria-label="주 메뉴" onClickCapture={onClickCapture}>
      <div className="rail-top">
        <Link to="/" className="rail-logo" aria-label="TeamTalk 처음으로">T</Link>
        <div className="rail-group">
          <NavLink to="/" end className={item} title="오늘" aria-label="오늘">
            <Icon name="home" />
          </NavLink>
          <NavLink to="/w/approval" className={() => item({ isActive: workActive })} title="업무 메뉴" aria-label="업무 메뉴">
            <Icon name="chart-bar" />
          </NavLink>
          <NavLink to="/w/calendar" className={item} title="캘린더" aria-label="캘린더">
            <Icon name="calendar" />
          </NavLink>
          <NavLink to="/drive" className={item} title="드라이브 · 편집기" aria-label="드라이브 · 편집기">
            <Icon name="folder" className="rail-drawn" />
          </NavLink>
        </div>
      </div>
      <div className="rail-group rail-bottom">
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
