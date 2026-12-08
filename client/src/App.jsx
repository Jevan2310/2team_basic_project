import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './auth/useAuth.js';
import RequireAuth from './auth/RequireAuth.jsx';
import Toasts from './notifications/Toasts.jsx';
import StatusPage from './pages/StatusPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import ChatWidget from './chat/ChatWidget.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import DrivePage from './pages/DrivePage.jsx';
import { confirmLeave } from './editors/unsaved.js';
import MainPage from './workspace/MainPage.jsx';
import AppRail from './workspace/AppRail.jsx';
import Logo from './components/common/Logo.jsx';
import DemoProvider from './workspace/DemoProvider.jsx';
import { ProfileCardProvider } from './components/users/ProfileCard.jsx';
import { isMessengerPath } from './workspace/paths.js';

export default function App() {
  const { user } = useAuth();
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
      {/* 사진·이름을 누르면 뜨는 프로필 카드 (로그인했을 때만 — 로그인 전에는 누를 사람이 없음) */}
      <ProfileCardProvider enabled={Boolean(user)}>
      {/* 로그인하면 왼쪽 아이콘 줄(피그마 시안) + 오른쪽 화면, 로그인 전에는 위쪽에 얇은 메뉴 */}
      <div className={`app-shell ${user ? 'with-rail' : ''}`}>
        {user ? (
          <AppRail onClickCapture={guardLeave} />
        ) : (
          <nav className="topnav">
            <NavLink to="/" end className="brand" aria-label="TAVO 처음으로"><Logo size={28} /></NavLink>
            <NavLink to="/status" className="topnav-tab">상태</NavLink>
            {/* 로그인·회원가입 바로가기는 두 화면 아래쪽 "계정이 없나요? / 이미 계정이 있나요?" 링크와 겹쳐서 뺐다 */}
          </nav>
        )}
        <div className="app-content">
          <Routes>
            {/* 메인 = 메신저 (초안): 오늘 · 채널 대화 · 업무 메뉴. 드라이브·편집기는 /drive (채팅은 오른쪽 아래 팝업) */}
            <Route path="/" element={<RequireAuth><MainPage /></RequireAuth>} />
            <Route path="/chat" element={<RequireAuth><MainPage /></RequireAuth>} />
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
        </div>
      </div>
      {user && <Toasts />}
      {/* 메인(메신저)에서는 채팅이 가운데에 있으니 팝업을 띄우지 않는다 */}
      {!messenger && <ChatWidget />}
      </ProfileCardProvider>
    </DemoProvider>
  );
}
