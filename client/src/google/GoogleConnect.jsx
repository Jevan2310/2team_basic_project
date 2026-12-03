import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { useGoogleStatus, connectGoogle, connectFeed, disconnectGoogle } from './googleCalendar.js';

// 캘린더 화면 위쪽의 "Google 캘린더 연결" 버튼.
// 누르면 연결 방법을 고르는 창: ① 주소로 연결 (바로 가능, 보기만) ② 구글 계정으로 연결 (서버 설정이 있을 때만)
// 연결돼 있으면 "✓ Google …" 과 "연결 끊기"
export default function GoogleConnect({ toast }) {
  const { token } = useAuth();
  const status = useGoogleStatus();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!status) return <button type="button" disabled>Google 확인 중…</button>;
  if (status.failed) {
    return (
      <button type="button" onClick={() => toast('구글 연결 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.')}>
        Google 캘린더
      </button>
    );
  }

  if (status.connected) {
    const label = status.mode === 'oauth' ? `✓ Google${status.email ? ` · ${status.email}` : ''}` : '✓ Google (주소 연결 · 보기만)';
    return (
      <>
        <span className="tt-google-on" title={label}>
          {label}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await disconnectGoogle(token);
              toast('구글 캘린더 연결을 끊었어요.');
            } catch (err) {
              toast(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          연결 끊기
        </button>
      </>
    );
  }

  return (
    <>
      <button type="button" className="primary" onClick={() => setOpen(true)}>
        Google 캘린더 연결
      </button>
      {open && <ConnectDialog configured={status.configured} token={token} toast={toast} onClose={() => setOpen(false)} />}
    </>
  );
}

function ConnectDialog({ configured, token, toast, onClose }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!url.trim()) return setError('주소를 붙여 넣어 주세요.');
    setBusy(true);
    setError('');
    try {
      await connectFeed(token, url.trim());
      toast('구글 캘린더를 연결했어요. 내 구글 일정이 캘린더에 같이 보여요.');
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const oauth = async () => {
    setBusy(true);
    try {
      await connectGoogle(token); // 구글 허락 화면으로 이동
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="📅 Google 캘린더 연결" onClose={onClose} wide>
      <form className="dialog-form composer tt-gconnect" onSubmit={submit}>
        <section>
          <h3>
            ① 캘린더 주소로 연결 <span className="tt-real">바로 가능</span>
          </h3>
          <p className="muted composer-hint">내 구글 일정을 TeamTalk 캘린더·홈에서 같이 봐요. (보기만 · TeamTalk 일정은 "Google 캘린더에 추가" 링크로 넣어요)</p>
          <ol className="tt-gsteps">
            <li>
              컴퓨터에서{' '}
              <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">
                Google 캘린더 설정 ↗
              </a>{' '}
              을 열어요.
            </li>
            <li>왼쪽 <strong>내 캘린더의 설정</strong>에서 내 이름(캘린더)을 눌러요.</li>
            <li>
              아래쪽 <strong>캘린더 통합</strong> → <strong>iCal 형식의 비공개 주소</strong>를 복사해요.
            </li>
            <li>아래 칸에 붙여 넣고 연결을 눌러요.</li>
          </ol>
          <label>
            iCal 형식의 비공개 주소
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics"
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </label>
          <p className="muted composer-hint">
            🔒 이 주소를 아는 사람은 내 일정을 모두 볼 수 있어요. 다른 곳에 올리지 마세요. 새어 나갔다면 같은 화면의 <strong>재설정</strong>을 눌러 주세요. (서버에는 잠가서 저장해요)
          </p>
          {error && <p className="form-error">{error}</p>}
          <div className="dialog-buttons">
            <button type="button" onClick={onClose}>
              취소
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? '확인 중…' : '주소로 연결'}
            </button>
          </div>
        </section>

        <section className={configured ? '' : 'tt-gdisabled'}>
          <h3>② Google 계정으로 연결 {!configured && <span className="tt-proto">현재 이용 불가</span>}</h3>
          <p className="muted composer-hint">
            구글 로그인으로 허락하면 보기에 더해 회의실 예약·휴가를 <strong>내 구글 캘린더에 바로 추가</strong>할 수 있어요.
          </p>
          {configured ? (
            <button type="button" disabled={busy} onClick={oauth}>
              Google 계정으로 연결
            </button>
          ) : (
            <>
              <button type="button" disabled>
                Google 계정으로 연결
              </button>
              <p className="muted composer-hint">현재 이용할 수 없어요. 회사(관리자)가 구글 연동 설정을 마치면 열려요.</p>
            </>
          )}
        </section>
      </form>
    </Dialog>
  );
}
