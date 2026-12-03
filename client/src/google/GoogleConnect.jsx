import { useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { useGoogleStatus, connectGoogle, disconnectGoogle } from './googleCalendar.js';

// 캘린더 화면 위쪽의 "Google 캘린더 연결" 버튼 (연결돼 있으면 계정과 "연결 끊기")
export default function GoogleConnect({ toast }) {
  const { token } = useAuth();
  const status = useGoogleStatus();
  const [busy, setBusy] = useState(false);

  const run = (fn) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <button type="button" disabled>Google 확인 중…</button>;
  if (!status.configured) {
    return (
      <button type="button" onClick={() => toast(status.failed ? '구글 연결 상태를 확인하지 못했어요.' : '서버에 구글 연동 설정이 아직 없어요 (server/.env.example 의 GOOGLE_CLIENT_ID 참고)')}>
        Google 연동 (설정 필요)
      </button>
    );
  }
  if (!status.connected) {
    return (
      <button type="button" className="primary" disabled={busy} onClick={run(() => connectGoogle(token))}>
        Google 캘린더 연결
      </button>
    );
  }
  return (
    <>
      <span className="tt-google-on" title={status.email ?? ''}>
        ✓ Google{status.email ? ` · ${status.email}` : ''}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={run(async () => {
          await disconnectGoogle(token);
          toast('구글 캘린더 연결을 끊었어요.');
        })}
      >
        연결 끊기
      </button>
    </>
  );
}
