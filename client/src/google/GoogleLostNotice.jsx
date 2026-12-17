import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import Dialog from '../components/common/Dialog.jsx';
import { connectGoogle, refreshGoogleStatus } from './googleCalendar.js';

// 구글 연결이 끊겼다는 알림 (2026-12-17) — 관리자가 정한 유지기간이 지났거나 구글 쪽에서 끊긴 경우
//   접속 중: 하던 일을 막지 않게 오른쪽 위 토스트 → 누르면 다시 연결 창 (LOST_LINK)
//   접속 중이 아니었음: 다음에 들어왔을 때(또는 실시간이 다시 이어졌을 때) 창을 바로 띄움
// 닫거나 다시 연결하면 서버에서 지워져서 다시 뜨지 않는다. 토스트를 놓쳤으면 다음에 들어올 때 창으로 보인다
const LOST_PARAM = 'googleLost';
const LOST_LINK = `/w/calendar?${LOST_PARAM}=1`;
const TOAST_MS = 8000;

export default function GoogleLostNotice() {
  const { token, user } = useAuth();
  const { notify } = useUnread();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [lost, setLost] = useState(null); // { email, reason, lostAt }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = Boolean(token && user && !user.mustChangePassword);

  const check = useCallback(() => {
    api('/google/lost', { token })
      .then((d) => setLost(d.lost))
      .catch(() => {}); // 알림일 뿐이라 실패하면 조용히 넘어감 (다음에 들어올 때 다시 물음)
  }, [token]);

  useEffect(() => {
    if (!ready) return undefined;
    check();
    const onLost = ({ reason }) => {
      refreshGoogleStatus(token); // 캘린더 · 드라이브의 "연결됨" 표시도 바로 바뀌게
      notify({ kind: 'error', roomName: '구글 연결이 끊겼어요', content: `${reason === 'expired' ? '기간 만료 · ' : ''}눌러서 다시 연결하세요`, link: LOST_LINK, ms: TOAST_MS });
    };
    socket.on('google:lost', onLost);
    socket.io.on('reconnect', check); // 끊겨 있던 사이 놓친 알림
    return () => {
      socket.off('google:lost', onLost);
      socket.io.off('reconnect', check);
    };
  }, [ready, check, notify, token]);

  // 토스트를 눌러서 왔으면 창을 띄우고 주소에서 지운다
  const asked = new URLSearchParams(search).has(LOST_PARAM);
  useEffect(() => {
    if (!ready || !asked) return;
    check();
    navigate(pathname, { replace: true });
  }, [ready, asked, check, navigate, pathname]);

  if (!ready || !lost) return null;

  const close = () => {
    setLost(null);
    setError('');
    api('/google/lost', { method: 'DELETE', token }).catch(() => {});
  };
  const reconnect = async () => {
    setBusy(true);
    setError('');
    try {
      await connectGoogle(token, pathname.startsWith('/drive') ? pathname : undefined); // 구글 허락 화면으로 이동
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="구글 연결이 끊겼어요" onClose={close} className="pw-age-dialog">
      <p>
        {lost.reason === 'expired' ? '관리자가 정한 유지기간이 지나서' : '구글에서 권한이 취소됐거나 만료돼서'} 구글 계정
        {lost.email && <strong> {lost.email}</strong>} 연결이 끊겼어요.
        <br />
        다시 연결하면 구글 캘린더와 구글 문서를 계속 쓸 수 있어요.
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="pw-age-actions">
        <button type="button" className="pw-age-later" onClick={close}>닫기</button>
        <button type="button" className="pw-age-now" onClick={reconnect} disabled={busy} autoFocus>다시 연결</button>
      </div>
    </Dialog>
  );
}
