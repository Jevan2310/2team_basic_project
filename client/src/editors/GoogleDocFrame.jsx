import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { downloadFile } from '../lib/drive.js';
import { connectGoogle, refreshGoogleStatus } from '../google/googleCalendar.js';

// 구글 문서·시트·슬라이드 탭: 서버에 "열기"를 물어(그때 내 구글 계정에 공유도 맞춰 줌) 받은 구글 편집 주소를 탭 안에 띄운다
// - 저장은 구글이 자동으로 (TeamTalk 저장 버튼 없음), 여러 사람이 같이 고치면 구글 화면에서 실시간으로 보임
// - 이 브라우저에 연결한 구글 계정으로 로그인돼 있어야 함. 화면이 안 뜨면(다른 계정·쿠키 차단) "새 탭에서 열기"
const KIND_LABEL = { document: '구글 문서', spreadsheet: '구글 시트', presentation: '구글 슬라이드' };
const ROLE_LABEL = { owner: '내가 만든 문서', writer: '편집 가능', reader: '보기만' };
const CONNECT_CODES = new Set(['google_connect_needed', 'google_reconnect', 'google_not_connected']);
// 공유 방식 (만든 사람만 바꿈). 관리자는 어떤 방식이든 편집자로 공유됨
const SHARE_MODES = [
  { value: 'folder', label: '폴더 권한 따름', hint: '폴더에서 보기 권한 → 보기, 편집 권한 → 편집' },
  { value: 'view', label: '모두 보기만', hint: '폴더 권한이 있어도 보기만 (관리자는 편집)' },
  { value: 'private', label: '나만', hint: '다른 사람 공유를 거둠 (관리자는 편집)' },
];

export default function GoogleDocFrame({ file, token }) {
  const [state, setState] = useState({ loading: true });
  const [retry, setRetry] = useState(0);
  const [note, setNote] = useState('');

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
  const changeMode = async (mode) => {
    setNote('공유를 바꾸는 중…');
    try {
      await api(`/drive/files/${file.id}/google`, { method: 'PATCH', token, body: { mode } });
      setState((prev) => ({ data: { ...prev.data, mode } }));
      setNote(`공유: ${SHARE_MODES.find((m) => m.value === mode)?.label} (관리자는 언제나 편집)`);
    } catch (err) {
      setNote(err.message);
    }
  };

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

  const { url, kind, email, role, owner, mode, canManage } = state.data;
  return (
    <div className="file-viewer gdoc-viewer">
      <header className="viewer-header">
        <span className="viewer-badge gdoc-badge">{KIND_LABEL[kind] ?? '구글'}</span>
        <span className="viewer-badge muted-badge">{ROLE_LABEL[role] ?? role}</span>
        <span className="viewer-meta hide-sm" title="이 구글 계정으로 열려요">
          {email}
          {owner && role !== 'owner' ? ` · 만든 사람 ${owner}` : ''}
        </span>
        <span className="viewer-status" role="status">{note || '자동 저장 (구글)'}</span>
        <div className="viewer-actions">
          {canManage && (
            <label className="gdoc-share" title={SHARE_MODES.find((m) => m.value === mode)?.hint}>
              공유
              <select value={mode} onChange={(e) => changeMode(e.target.value)} aria-label="공유 방식">
                {SHARE_MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </label>
          )}
          <a className="button-like" href={url} target="_blank" rel="noreferrer" title="구글에서 새 탭으로 열기">새 탭 ↗</a>
          <button type="button" onClick={download} title="오피스 파일로 내려받기">⬇</button>
        </div>
      </header>
      <p className="gdoc-hint muted">
        화면에 "액세스 권한 필요"나 로그인 창이 보이면 이 브라우저가 다른 구글 계정({email}이 아닌)으로 로그인돼 있거나 쿠키가 막힌 거예요 →{' '}
        <a href={url} target="_blank" rel="noreferrer">새 탭에서 열기</a>
      </p>
      <div className="viewer-body">
        <iframe className="gdoc-frame" src={url} title={file.name} allow="clipboard-read; clipboard-write" />
      </div>
    </div>
  );
}
