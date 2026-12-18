import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth.js';
import Logo from '../components/common/Logo.jsx';

// 로그인해야 볼 수 있는 화면을 감싼다. 로그인 안 했으면 로그인 화면으로 보낸다.
// 로그인한 뒤에는 보던 화면이 아니라 항상 홈으로 간다 (LoginPage) → 그래서 보던 주소를 넘기지 않는다 (2026-12-16)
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
  if (!user) return <Navigate to="/login" replace />;
  // 관리자가 만들어 준 임시 비밀번호로 들어왔으면 새 비밀번호를 정하기 전까지 비밀번호 바꾸기 화면만 (2026-12-09)
  if (user.mustChangePassword && location.pathname !== '/password') return <Navigate to="/password" replace />;
  // 보안 등록 필수(관리자 정책)에 걸리면 서약 + 본인 확인 수단을 등록하기 전까지 설정 › 보안만 (2026-12-18)
  if (user.securityLocked && !location.pathname.startsWith('/settings/security')) return <Navigate to="/settings/security" replace />;
  return children;
}
