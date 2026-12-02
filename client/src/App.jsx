import { Routes, Route, Link, NavLink, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './auth/useAuth.js';
import RequireAuth from './auth/RequireAuth.jsx';
import Toasts from './notifications/Toasts.jsx';
import StatusPage from './pages/StatusPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import ChatWidget from './chat/ChatWidget.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import DrivePage from './pages/DrivePage.jsx';
import Avatar from './components/users/Avatar.jsx';
import { confirmLeave } from './editors/unsaved.js';
import MainPage from './workspace/MainPage.jsx';
import DemoProvider from './workspace/DemoProvider.jsx';
import { isMessengerPath } from './workspace/paths.js';

export default function App() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const messenger = isMessengerPath(pathname);

  // [편집기 시험판 A] 저장 안 한 탭이 있을 때 위쪽 메뉴로 드라이브를 떠나면(프로필·상태·로그아웃) 한 번 묻기
  const guardLeave = (e) => {
    const link = e.target.closest('a[href]');
    const leaving = link ? !new URL(link.href).pathname.startsWith('/drive') : Boolean(e.target.closest('button'));
    if (leaving && !confirmLeave()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <DemoProvider>
      <nav className="topnav" onClickCapture={guardLeave}>
        <NavLink to="/" end className="brand">💬 TeamTalk</NavLink>
        <NavLink to="/" end className="topnav-tab">메신저</NavLink>
        <NavLink to="/drive" className="topnav-tab">📁 드라이브 · 편집기</NavLink>
        <NavLink to="/status" className="topnav-tab">상태</NavLink>
        <span className="topnav-right">
          {user ? (
            <>
              <Link to="/profile" className="me" title="내 프로필">
                <Avatar user={user} size={26} />
                <span>
                  {user.nickname}
                  {user.department && <span className="me-dept"> · {user.department}</span>}
                </span>
              </Link>
              <button type="button" className="link-button" onClick={logout}>로그아웃</button>
            </>
          ) : (
            <>
              <Link to="/login">로그인</Link>
              <Link to="/signup">회원가입</Link>
            </>
          )}
        </span>
      </nav>
      <Routes>
        {/* 메인 = 메신저 (초안): 오늘 · 채널 대화 · 업무 메뉴. 드라이브·편집기는 /drive (채팅은 오른쪽 아래 팝업) */}
        <Route path="/" element={<RequireAuth><MainPage /></RequireAuth>} />
        <Route path="/rooms/:roomId" element={<RequireAuth><MainPage /></RequireAuth>} />
        <Route path="/w/:menu" element={<RequireAuth><MainPage /></RequireAuth>} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
        <Route path="/drive" element={<RequireAuth><DrivePage /></RequireAuth>} />
        <Route path="/drive/trash" element={<RequireAuth><DrivePage key="trash" trash /></RequireAuth>} />
        <Route path="/drive/:folderId" element={<RequireAuth><DrivePage /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {user && <Toasts />}
      {/* 메인(메신저)에서는 채팅이 가운데에 있으니 팝업을 띄우지 않는다 */}
      {!messenger && <ChatWidget />}
    </DemoProvider>
  );
}
