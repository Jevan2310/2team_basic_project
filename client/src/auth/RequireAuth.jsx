import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth.js';
import Logo from '../components/common/Logo.jsx';

// 로그인해야 볼 수 있는 화면을 감싼다. 로그인 안 했으면 로그인 화면으로 보내고, 로그인 후 원래 화면으로 돌아온다.
export default function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  // 새로고침 직후 로그인 확인하는 동안: 가운데 로고가 은은하게 (0.3초 안에 끝나면 안 보임, index.css .app-boot)
  if (loading)
    return (
      <main className="app-boot" role="status" aria-label="불러오는 중">
        <Logo size={44} text={false} />
      </main>
    );
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // 관리자가 만들어 준 임시 비밀번호로 들어왔으면 새 비밀번호를 정하기 전까지 비밀번호 바꾸기 화면만 (2026-12-09)
  if (user.mustChangePassword && location.pathname !== '/password') return <Navigate to="/password" replace />;
  return children;
}
