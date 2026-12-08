import { useEffect, useMemo, useRef, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { driveApi, fileIcon, formatSize, groupByParent, rankOf, uploadToFolder } from '../lib/drive.js';

// 채팅방에 파일 공유하기 (11단계)
// - 드라이브에서 고르기: 내가 볼 수 있는 폴더 → 파일을 골라 카드로 보냄
// - 컴퓨터에서 올리기: 내가 편집할 수 있는 폴더에 올린 뒤 바로 카드로 보냄
// onShare(fileId) → { ok, message }
// initialMode·initialFiles: 채팅방에 컴퓨터 파일을 끌어다 놓았을 때 '올려서 공유'에 그 파일이 담긴 채로 연다
// verb·title: 다른 곳(공지 첨부 등)에서 쓸 때 "공유" 대신 다른 말로 (기본은 채팅 공유)
export default function ShareFileDialog({ onShare, onClose, initialMode = 'pick', initialFiles = [], verb = '공유', title = '파일 공유' }) {
  const { token } = useAuth();
  const [mode, setMode] = useState(initialMode); // 'pick' | 'upload'
  const [folders, setFolders] = useState(null);
  const [folderId, setFolderId] = useState(null);
  const [contents, setContents] = useState({ folderId: null, files: null, error: '' });
  const [picked, setPicked] = useState(null);
  const [localFiles, setLocalFiles] = useState(initialFiles);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    driveApi
      .tree(token)
      .then((d) => setFolders(d.folders))
      .catch((err) => setError(`폴더 목록을 불러오지 못했어요. (${err.message})`));
  }, [token]);

  // 고른 폴더의 파일 목록
  useEffect(() => {
    if (!folderId || mode !== 'pick') return undefined;
    let cancelled = false;
    driveApi
      .contents(folderId, token)
      .then((r) => !cancelled && setContents({ folderId, files: r.files, error: '' }))
      .catch((err) => !cancelled && setContents({ folderId, files: [], error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [folderId, mode, token]);

  const children = useMemo(() => groupByParent(folders ?? []), [folders]);
  const canUpload = (f) => rankOf(f.level) >= 2;
  const folderOptions = (parentId, depth) =>
    (children.get(parentId) ?? []).flatMap((f) => {
      const disabled = mode === 'upload' && !canUpload(f);
      return [
        <button
          type="button"
          key={f.id}
          className={`move-option ${folderId === f.id ? 'selected' : ''}`}
          style={{ paddingLeft: 10 + depth * 16 }}
          disabled={disabled}
          title={disabled ? '이 폴더에는 올릴 권한이 없어요' : f.name}
          onClick={() => {
            setFolderId(f.id);
            setPicked(null);
            setError('');
          }}
        >
          📁 {f.name}
          {f.locked && ' 🔒'}
        </button>,
        ...folderOptions(f.id, depth + 1),
      ];
    });

  const files = contents.folderId === folderId ? contents.files : null;

  const sharePicked = async () => {
    setBusy(true);
    const result = await onShare(picked.id);
    setBusy(false);
    if (result.ok) onClose();
    else setError(result.message);
  };

  const uploadAndShare = async () => {
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      const { files: uploaded } = await uploadToFolder(folderId, localFiles, token, setProgress);
      for (const f of uploaded) {
        const result = await onShare(f.id);
        if (!result.ok) throw new Error(`올리기는 됐지만 공유하지 못했어요: ${result.message}`);
      }
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Dialog title={title} onClose={onClose} wide>
      <div className="share-tabs" role="tablist">
        {[
          ['pick', '📁 드라이브에서 고르기'],
          ['upload', `⬆ 컴퓨터에서 올려서 ${verb}`],
        ].map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={mode === m ? 'active' : ''}
            onClick={() => {
              setMode(m);
              setError('');
              if (m === 'upload' && folderId && folders && !canUpload(folders.find((f) => f.id === folderId) ?? {})) setFolderId(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="share-body">
        <div className="share-folders move-list" aria-label="폴더">
          {!folders && !error && <p className="muted">불러오는 중…</p>}
          {folders && !folders.length && <p className="muted">볼 수 있는 폴더가 없어요.</p>}
          {folders && folderOptions(null, 0)}
        </div>

        {mode === 'pick' ? (
          <div className="share-files" aria-label="파일">
            {!folderId && <p className="muted">왼쪽에서 폴더를 고르세요.</p>}
            {folderId && !files && <p className="muted">불러오는 중…</p>}
            {contents.error && contents.folderId === folderId && <p className="form-error">{contents.error}</p>}
            {files && !files.length && !contents.error && <p className="muted">이 폴더에는 파일이 없어요.</p>}
            {files?.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`share-file ${picked?.id === f.id ? 'selected' : ''}`}
                onClick={() => setPicked(f)}
              >
                <span aria-hidden="true">{fileIcon(f.name)}</span>
                <span className="share-file-name">{f.name}</span>
                <small className="muted">{formatSize(f.size)}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="share-files">
            <p className="muted">올릴 폴더를 왼쪽에서 고르고(편집 권한이 있는 폴더만), 파일을 고르세요.</p>
            <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => setLocalFiles([...e.target.files])} />
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              컴퓨터에서 파일 고르기
            </button>
            {localFiles.length > 0 && (
              <ul className="share-local">
                {localFiles.map((f) => (
                  <li key={`${f.name}-${f.size}`}>
                    {fileIcon(f.name)} {f.name} <small className="muted">{formatSize(f.size)}</small>
                  </li>
                ))}
              </ul>
            )}
            {progress !== null && <p className="muted">올리는 중… {Math.round(progress * 100)}%</p>}
          </div>
        )}
      </div>

      {error && <p className="form-error">{error}</p>}
      <div className="dialog-buttons">
        <button type="button" onClick={onClose}>취소</button>
        {mode === 'pick' ? (
          <button type="button" className="primary" onClick={sharePicked} disabled={busy || !picked}>
            {picked ? `"${picked.name}" ${verb}` : verb}
          </button>
        ) : (
          <button type="button" className="primary" onClick={uploadAndShare} disabled={busy || !folderId || !localFiles.length}>
            올리고 {verb}
          </button>
        )}
      </div>
    </Dialog>
  );
}
