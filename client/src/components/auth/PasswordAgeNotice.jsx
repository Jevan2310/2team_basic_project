import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../common/Dialog.jsx';

// 비밀번호 90일 변경 알림 (2026-12-15) — 강제 아님
// 로그인한 뒤 서버에 한 번 물어서(GET /users/me/password-status) 90일이 지났으면 창을 띄운다.
//   [지금 변경] → /password,  [나중에] → 이번 로그인 동안은 다시 안 띄움
// "이번 로그인" = 지금 토큰. 토큰 끝부분을 이 브라우저에 적어 두고, 새로 로그인해서 토큰이 바뀌면 다시 뜬다
//   (같은 브라우저의 다른 탭도 같은 토큰을 쓰므로 한 번 [나중에] 하면 모든 탭에서 안 뜸)
const SNOOZE_KEY = 'pwAgeSnoozed';
const tokenTag = (token) => String(token ?? '').slice(-24);

export default function PasswordAgeNotice() {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [days, setDays] = useState(null); // 띄울 때만 숫자

  useEffect(() => {
    if (!token || !user || user.mustChangePassword) return undefined;
    if (localStorage.getItem(SNOOZE_KEY) === tokenTag(token)) return undefined;
    let alive = true;
    api('/users/me/password-status', { token })
      .then((s) => alive && s.due && setDays(s.days))
      .catch(() => {}); // 알림일 뿐이라 실패하면 조용히 넘어감
    return () => {
      alive = false;
    };
    // 로그인(토큰)마다 한 번만 묻는다 — user 객체가 바뀔 때마다 다시 묻지 않게 id 만 봄
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.id]);

  // 비밀번호 화면에서는 띄우지 않는다 (이미 바꾸러 온 것)
  if (days == null || pathname === '/password') return null;

  const later = () => {
    localStorage.setItem(SNOOZE_KEY, tokenTag(token));
    setDays(null);
  };
  const changeNow = () => {
    setDays(null);
    navigate('/password');
  };

  return (
    <Dialog title="비밀번호를 바꿔 주세요" onClose={later} className="pw-age-dialog">
      <p>
        비밀번호를 바꾼 지 <strong>{days}일</strong>이 지났어요.
        <br />
        안전을 위해 90일마다 새 비밀번호로 바꾸는 것을 권해요.
      </p>
      <div className="pw-age-actions">
        <button type="button" className="pw-age-later" onClick={later}>나중에</button>
        <button type="button" className="pw-age-now" onClick={changeNow} autoFocus>지금 변경</button>
      </div>
    </Dialog>
  );
}
