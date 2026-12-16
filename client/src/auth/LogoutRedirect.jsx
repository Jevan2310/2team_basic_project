import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './useAuth.js';

// 로그인돼 있다가 풀리면(로그아웃 버튼 · 자동 로그아웃 · 다른 탭에서 로그아웃) 어느 화면이든 로그인 화면으로 (2026-12-16).
// 대부분은 RequireAuth 가 보내 주지만, 로그인 없이도 볼 수 있는 화면(/status · /terms · /privacy)은 로그아웃해도 그대로 남아 있었다.
// - 처음부터 로그인 안 한 채 그 주소로 들어온 사람은 보내지 않는다 (token 이 있다가 없어진 때만)
// - user 가 아니라 token 을 본다: 다른 탭에서 다시 로그인하면 user 는 잠깐 비지만 로그인은 이어진다
// - App 안에 두면 안 된다: 로그아웃하면 PerUser 의 key 가 바뀌어 App 이 통째로 새로 만들어져서
//   "로그인돼 있었다"는 기억이 사라진다 → PerUser 바깥(main.jsx)에 둔다
export default function LogoutRedirect() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const hadToken = useRef(Boolean(token));
  useEffect(() => {
    if (hadToken.current && !token) navigate('/login', { replace: true });
    hadToken.current = Boolean(token);
  }, [token, navigate]);
  return null;
}
