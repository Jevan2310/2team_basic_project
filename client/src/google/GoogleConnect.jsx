import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { useGoogleStatus, connectGoogle, connectFeed, disconnectGoogle } from './googleCalendar.js';
import GoogleG from './GoogleG.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';

// 캘린더 화면 오른쪽 위의 구글 G 아이콘. 마우스를 올리면 "Google 캘린더 연결" 이름이 뜬다
// 연결 안 됨 → 누르면 연결 방법 고르는 창: ① 주소로 연결 (바로 가능, 보기만) ② 구글 계정으로 연결 (서버 설정이 있을 때만)
// 연결됨 → 아이콘에 초록 점, 누르면 연결 정보와 "연결 끊기"
export default function GoogleConnect({ toast }) {
  const { token } = useAuth();
  const status = useGoogleStatus();
  const [open, setOpen] = useState(false);

  // 캘린더로 연결됐거나, 구글 계정만(드라이브 권한만) 연결돼 있어도 "연결됨" 창에서 끊을 수 있게
  const connected = Boolean(status?.connected || status?.account);
  const tip = !status ? 'Google 확인 중…' : connected ? 'Google 캘린더 연결됨' : 'Google 캘린더 연결';
  const onClick = () => {
    if (status?.failed) return toast('구글 연결 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    setOpen(true);
  };

  return (
    <>
      <button type="button" className={`tt-iconbtn ${connected ? 'is-on' : ''}`} onClick={onClick} disabled={!status} aria-label={tip} data-tip={tip}>
        <GoogleG size={14} />
        {connected && <span className="tt-iconbtn-dot" aria-hidden="true" />}
      </button>
      {open && !connected && status && <ConnectDialog configured={status.configured} token={token} toast={toast} onClose={() => setOpen(false)} />}
      {open && connected && <ConnectedDialog status={status} token={token} toast={toast} onClose={() => setOpen(false)} />}
    </>
  );
}

// 연결됨: 어떤 방법으로 연결됐는지 + 연결 끊기
function ConnectedDialog({ status, token, toast, onClose }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false); // 내가 만든 구글 문서가 있으면 한 번 더 확인
  const ownedDocs = status.account?.ownedDocs ?? 0;
  const email = status.email ?? status.account?.email ?? '';
  const how = status.mode === 'oauth' ? 'Google 계정 · 보기 + 바로 추가' : status.mode === 'ical' ? '캘린더 주소 · 보기만' : 'Google 계정 · 드라이브만';
  const disconnect = async () => {
    if (ownedDocs > 0 && !confirming) return setConfirming(true);
    setBusy(true);
    try {
      await disconnectGoogle(token);
      toast('구글 연결을 끊었어요.');
      onClose();
    } catch (err) {
      toast(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Google 연결" onClose={onClose} className="gconn-dialog">
      <div className="gconn-account">
        <span className="gconn-logo">
          <GoogleG size={20} />
        </span>
        <span className="gconn-who">
          <strong>{email || 'Google 캘린더'}</strong>
          <small>
            <span className="gconn-dot" aria-hidden="true" />
            연결됨 · {how}
          </small>
        </span>
      </div>
      <p className="gconn-sub">
        {status.mode ? '내 구글 일정이 캘린더와 홈 "오늘 일정"에 같이 보여요.' : '드라이브의 구글 문서에 쓰는 연결이에요. 캘린더 일정은 가져오지 않아요.'}
      </p>
      {confirming && (
        <p className="gconn-warn" role="alert">
          내가 만든 구글 문서가 {ownedDocs}개 있어요. 끊으면 팀원들이 그 문서를 열 수 없고, TeamTalk 에서 지우거나 이름을 바꿔도 구글에 반영되지 않아요.
        </p>
      )}
      <div className="gconn-footer">
        <button type="button" className={`gconn-text ${confirming ? 'danger' : ''}`} disabled={busy} onClick={disconnect}>
          {confirming ? '그래도 끊기' : '연결 끊기'}
        </button>
        <button type="button" className="gconn-primary" onClick={onClose}>
          완료
        </button>
      </div>
    </Dialog>
  );
}

// 연결 안 됨: 구글 계정으로 연결(기본, 큰 버튼) + 캘린더 주소로 연결(보기만, 접어 둠)
function ConnectDialog({ configured, token, toast, onClose }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedOpen, setFeedOpen] = useState(!configured); // 구글 계정 연결을 못 쓰면 주소 연결을 펼쳐 둠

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
    setError('');
    try {
      await connectGoogle(token); // 구글 허락 화면으로 이동
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="Google 캘린더 연결" onClose={onClose} className="gconn-dialog">
      <p className="gconn-sub">내 구글 일정을 TeamTalk 캘린더에서 같이 봐요.</p>

      {configured ? (
        <>
          <button type="button" className="gconn-google" disabled={busy} onClick={oauth}>
            <GoogleG size={18} />
            Google 계정으로 연결
          </button>
          <p className="gconn-note">일정 보기 + TeamTalk 에서 구글 캘린더에 바로 추가</p>
        </>
      ) : (
        <p className="gconn-note">Google 계정 연결은 지금 쓸 수 없어요 (관리자 설정 필요). 아래 주소로 연결할 수 있어요.</p>
      )}

      <div className={`gconn-feed ${feedOpen ? 'open' : ''}`}>
        <button type="button" className="gconn-feed-toggle" aria-expanded={feedOpen} onClick={() => setFeedOpen((v) => !v)}>
          <span>
            캘린더 주소로 연결 <small>보기만</small>
          </span>
          <Glyph name="chevron" size={18} className="gconn-chevron" />
        </button>
        {feedOpen && (
          <form className="gconn-feed-body" onSubmit={submit}>
            <ol className="gconn-steps">
              <li>
                <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">
                  구글 캘린더 설정
                </a>{' '}
                → 내 캘린더 → 캘린더 통합
              </li>
              <li>iCal 형식의 비공개 주소를 복사해 붙여 넣기</li>
            </ol>
            <div className="gconn-input">
              <Glyph name="link" size={18} />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://calendar.google.com/…/basic.ics"
                aria-label="iCal 형식의 비공개 주소"
                autoComplete="off"
                spellCheck={false}
                autoFocus={!configured}
              />
            </div>
            <p className="gconn-note">이 주소는 다른 곳에 올리지 마세요.</p>
            <div className="gconn-footer">
              <button type="submit" className="gconn-primary" disabled={busy || !url.trim()}>
                {busy ? '확인 중…' : '연결'}
              </button>
            </div>
          </form>
        )}
      </div>

      {error && (
        <p className="gconn-warn" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
