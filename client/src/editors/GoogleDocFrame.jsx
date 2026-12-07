import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { downloadFile } from '../lib/drive.js';
import { connectGoogle, refreshGoogleStatus } from '../google/googleCalendar.js';
import GoogleShareDialog from './GoogleShareDialog.jsx';
import { FileIcon, Glyph } from '../components/drive/DriveIcon.jsx';
import EmptyState from './EmptyState.jsx';
import { displayName } from '../lib/fileKind.js';

// 이 브라우저에서 이 구글 계정으로 구글 문서를 한 번이라도 열었는지 (처음 한 번만 안내 카드)
// 브라우저 저장소가 막혀 있으면 매번 카드가 보여도 괜찮게 try/catch
const readyKey = (email) => `teamtalk.gdocReady:${email}`;
const isReady = (email) => {
  try {
    return localStorage.getItem(readyKey(email)) === '1';
  } catch {
    return false;
  }
};
const markReady = (email) => {
  try {
    localStorage.setItem(readyKey(email), '1');
  } catch {
    // 저장 못 해도 이번에는 열림
  }
};

// 구글 문서·시트·슬라이드 탭: 서버에 "열기"를 물어(그때 내 구글 계정에 공유도 맞춰 줌) 받은 구글 편집 주소를 탭 안에 띄운다
// - 저장은 구글이 자동으로 (TeamTalk 저장 버튼 없음), 여러 사람이 같이 고치면 구글 화면에서 실시간으로 보임
// - 이 브라우저에 연결한 구글 계정으로 로그인돼 있어야 함. 화면이 안 뜨면(다른 계정·쿠키 차단) "새 탭에서 열기"
const KIND_LABEL = { document: '구글 문서', spreadsheet: '구글 시트', presentation: '구글 슬라이드' };
const ROLE_LABEL = { owner: '내가 만든 문서', writer: '편집자', commenter: '댓글 작성자', reader: '뷰어' };
const CONNECT_CODES = new Set(['google_connect_needed', 'google_reconnect', 'google_not_connected']);

export default function GoogleDocFrame({ file, token }) {
  const [state, setState] = useState({ loading: true });
  const [retry, setRetry] = useState(0);
  const [note, setNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const [opened, setOpened] = useState(false); // 안내 카드에서 "문서 열기"를 누름 // 공유 관리 창 (구글 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서 대신)

  useEffect(() => {
    let alive = true;
    api(`/drive/files/${file.id}/google`, { method: 'POST', token })
      .then((data) => alive && setState({ data }))
      .catch((err) => {
        if (!alive) return;
        setState({ error: err.message, code: err.code });
        if (CONNECT_CODES.has(err.code)) refreshGoogleStatus(token);
      });
    return () => {
      alive = false;
    };
  }, [file.id, token, retry]);

  const connect = () => connectGoogle(token, `/drive/${file.folderId}?file=${file.id}`).catch((err) => setNote(err.message));
  const download = () => downloadFile(file, token).catch((err) => setNote(err.message));

  if (state.loading) return <p className="muted viewer-message">구글 문서를 여는 중…</p>;
  if (state.error) {
    return (
      <div className="file-viewer">
        <EmptyState icon={<FileIcon name={file.name} size={30} />} tone="warn" title={displayName(file.name)} desc={state.error}>
          {CONNECT_CODES.has(state.code) ? (
            <button type="button" className="empty-state-btn primary" onClick={connect}>
              구글 계정 연결하기
            </button>
          ) : state.code ? (
            <button type="button" className="empty-state-btn primary" onClick={() => setRetry((n) => n + 1)}>
              <Glyph name="refresh" size={16} />
              다시 시도
            </button>
          ) : null}
        </EmptyState>
        {note && <p className="form-error empty-state-error">{note}</p>}
      </div>
    );
  }

  const { url, kind, email, role, owner, canManage } = state.data;
  const showIntro = !opened && !isReady(email);
  const openDoc = () => {
    markReady(email);
    setOpened(true);
  };
  // 구글 로그인은 새 창에서 (구글이 틀 안에서는 로그인 창을 막음). 로그인 뒤 그 창에서 문서가 열림
  const loginUrl = `https://accounts.google.com/AccountChooser?Email=${encodeURIComponent(email)}&continue=${encodeURIComponent(url)}`;
  return (
    <div className="file-viewer gdoc-viewer">
      <header className="viewer-header">
        <span className="viewer-kind">{KIND_LABEL[kind] ?? '구글'}</span>
        <span className="viewer-meta">{ROLE_LABEL[role] ?? role}</span>
        <span className="viewer-meta hide-sm" title="이 구글 계정으로 열려요">
          {email}
          {owner && role !== 'owner' ? ` · 만든 사람 ${owner}` : ''}
        </span>
        <span className="viewer-status" role="status">{note || '자동 저장'}</span>
        <div className="viewer-actions">
          {canManage && (
            <button type="button" className="share-btn" onClick={() => setSharing(true)} title="구글 공유 창과 같은 내용 (사용자 추가·권한·일반 액세스)">
              <Glyph name="share" size={18} />
              공유
            </button>
          )}
          <a className="icon-btn" href={url} target="_blank" rel="noreferrer" title={`구글에서 새 탭으로 열기\n(여기 화면에 "액세스 권한 필요"나 로그인 창이 보이면, 이 브라우저가 ${email} 이 아닌 다른 구글 계정으로 로그인돼 있거나 쿠키가 막힌 거예요. 새 탭에서 열어 주세요)`} aria-label="구글에서 새 탭으로 열기">
            <Glyph name="openNew" size={20} />
          </a>
          <button type="button" className="icon-btn" onClick={download} title="오피스 파일로 내려받기" aria-label="오피스 파일로 내려받기">
            <Glyph name="download" size={20} />
          </button>
        </div>
      </header>
      <div className="viewer-body">
        {showIntro ? (
          <div className="gdoc-intro">
            <div className="gdoc-intro-card">
              <FileIcon name={file.name} size={40} />
              <h3>{KIND_LABEL[kind] ?? '구글 문서'}를 여기서 열어요</h3>
              <p>
                이 브라우저가 <strong>{email}</strong> 구글 계정에 로그인돼 있어야 보여요.
                <br />
                로그인돼 있지 않으면 먼저 로그인해 주세요.
              </p>
              <div className="gdoc-intro-buttons">
                <a className="gdoc-intro-secondary" href={loginUrl} target="_blank" rel="noreferrer">
                  구글 로그인
                  <Glyph name="openNew" size={16} />
                </a>
                <button type="button" className="gdoc-intro-primary" onClick={openDoc}>
                  열기
                </button>
              </div>
              <small>한 번 열고 나면 다음부터는 바로 열려요</small>
            </div>
          </div>
        ) : (
          <iframe className="gdoc-frame" src={url} title={file.name} allow="clipboard-read; clipboard-write" />
        )}
      </div>
      {sharing && <GoogleShareDialog file={file} token={token} url={url.split('?')[0]} onClose={() => setSharing(false)} />}
    </div>
  );
}
