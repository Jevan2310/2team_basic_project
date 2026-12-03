import { useEffect, useRef, useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { NEW_FILE_KINDS, freeName } from '../../lib/newFile.js';

// 새 파일 만들기 창: 종류(문서·텍스트·엑셀) + 이름 → onCreate(kind, name) 이 오류 문구를 돌려주면 보여 줌
export default function NewFileDialog({ folderName, takenNames = [], onCreate, onClose }) {
  const [kind, setKind] = useState('md');
  const meta = NEW_FILE_KINDS.find((k) => k.key === kind);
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
    if (!name.trim() || busy) return;
    setBusy(true);
    const message = await onCreate(kind, name.trim());
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <Dialog title={`새 파일 — ${folderName}`} onClose={onClose}>
      <form className="dialog-form newfile" onSubmit={submit}>
        <div className="newfile-kinds" role="radiogroup" aria-label="파일 종류">
          {NEW_FILE_KINDS.map((k) => (
            <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} className={kind === k.key ? 'on' : ''} onClick={() => choose(k)}>
              <span className={`newfile-icon ${k.key}`} aria-hidden="true">
                {k.key === 'xlsx' ? '▦' : k.key === 'md' ? '¶' : '≡'}
              </span>
              <strong>{k.label}</strong>
              <small>{k.ext}</small>
            </button>
          ))}
        </div>
        <p className="muted newfile-desc">{meta.desc}</p>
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
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            {busy ? '만드는 중…' : '만들고 열기'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
