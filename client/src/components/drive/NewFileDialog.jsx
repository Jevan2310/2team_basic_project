import { useEffect, useRef, useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { NEW_FILE_KINDS, freeName } from '../../lib/newFile.js';
import { useAuth } from '../../auth/useAuth.js';
import { useGoogleStatus, connectGoogle } from '../../google/googleCalendar.js';

const ICON = { md: '¶', txt: '≡', xlsx: '▦', gdoc: 'G', gsheet: 'G', gslides: 'G' };

// 새 파일 만들기 창: 종류(문서·텍스트·엑셀 + 구글 문서·시트·슬라이드) + 이름 → onCreate(kind, name) 이 오류 문구를 돌려주면 보여 줌
// 구글 종류는 서버에 구글 연동 설정이 있을 때만 보이고, 내 구글 계정(드라이브 권한)을 연결해야 만들 수 있다
export default function NewFileDialog({ folderId, folderName, takenNames = [], onCreate, onClose }) {
  const { token } = useAuth();
  const google = useGoogleStatus();
  const kinds = NEW_FILE_KINDS.filter((k) => !k.google || google?.configured);
  const [kind, setKind] = useState('md');
  const meta = NEW_FILE_KINDS.find((k) => k.key === kind);
  const needConnect = Boolean(meta.google) && !google?.account?.drive;
  const [name, setName] = useState(() => freeName(meta.defaultName, meta.ext, takenNames));
  const [touched, setTouched] = useState(false); // 이름을 직접 고쳤으면 종류를 바꿔도 그대로
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // 종류를 고르면 이름 칸으로 돌아가 바로 Enter 로 만들 수 있게
  const choose = (k) => {
    setKind(k.key);
    if (!touched) setName(freeName(k.defaultName, k.ext, takenNames));
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy || needConnect) return;
    setBusy(true);
    const message = await onCreate(kind, name.trim());
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <Dialog title={`새 파일 — ${folderName}`} onClose={onClose}>
      <form className="dialog-form newfile" onSubmit={submit}>
        <div className="newfile-kinds" role="radiogroup" aria-label="파일 종류">
          {kinds.map((k) => (
            <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} className={kind === k.key ? 'on' : ''} onClick={() => choose(k)}>
              <span className={`newfile-icon ${k.key}`} aria-hidden="true">
                {ICON[k.key]}
              </span>
              <strong>{k.label}</strong>
              <small>{k.ext}</small>
            </button>
          ))}
        </div>
        <p className="muted newfile-desc">{meta.desc}</p>
        {needConnect && (
          <p className="newfile-connect">
            {google?.account ? '구글 드라이브 권한이 없어요. 다시 연결하면서 "Google Drive 파일"을 체크해 주세요.' : '구글 문서를 만들려면 내 구글 계정을 먼저 연결해 주세요.'}{' '}
            <button type="button" className="link-button" onClick={() => connectGoogle(token, `/drive/${folderId}`).catch((err) => setError(err.message))}>
              구글 계정 연결
            </button>
          </p>
        )}
        <label className="newfile-name">
          <input
            ref={inputRef}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setTouched(true);
            }}
            maxLength={240}
            aria-label="파일 이름"
          />
          <span className="muted">{meta.ext}</span>
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim() || needConnect}>
            {busy ? '만드는 중…' : '만들고 열기'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
