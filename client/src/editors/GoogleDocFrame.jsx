import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { downloadFile } from '../lib/drive.js';
import { connectGoogle, refreshGoogleStatus } from '../google/googleCalendar.js';
import GoogleShareDialog from './GoogleShareDialog.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';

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
  const [sharing, setSharing] = useState(false); // 공유 관리 창 (구글 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서 대신)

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
        <div className="no-preview">
          <div className="no-preview-icon" aria-hidden="true">🔗</div>
          <strong>{file.name}</strong>
          <p className="form-error">{state.error}</p>
          {CONNECT_CODES.has(state.code) ? (
            <button type="button" className="primary-button" onClick={connect}>구글 계정 연결하기</button>
          ) : state.code ? (
            <button type="button" className="primary-button" onClick={() => setRetry((n) => n + 1)}>다시 시도</button>
          ) : null}
          {note && <p className="form-error">{note}</p>}
        </div>
      </div>
    );
  }

  const { url, kind, email, role, owner, canManage } = state.data;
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
          <a className="icon-btn" href={url} target="_blank" rel="noreferrer" title="구글에서 새 탭으로 열기" aria-label="구글에서 새 탭으로 열기">
            <Glyph name="openNew" size={20} />
          </a>
          <button type="button" className="icon-btn" onClick={download} title="오피스 파일로 내려받기" aria-label="오피스 파일로 내려받기">
            <Glyph name="download" size={20} />
          </button>
          <span
            className="icon-btn info"
            tabIndex={0}
            role="img"
            aria-label="안내"
            title={`화면에 "액세스 권한 필요"나 로그인 창이 보이면, 이 브라우저가 다른 구글 계정(${email}이 아닌)으로 로그인돼 있거나 쿠키가 막힌 거예요. 옆의 새 탭 버튼으로 열어 주세요.`}
          >
            <Glyph name="info" size={20} />
          </span>
        </div>
      </header>
      <div className="viewer-body">
        <iframe className="gdoc-frame" src={url} title={file.name} allow="clipboard-read; clipboard-write" />
      </div>
      {sharing && <GoogleShareDialog file={file} token={token} onClose={() => setSharing(false)} />}
    </div>
  );
}
