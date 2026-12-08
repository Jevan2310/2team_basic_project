import { useEffect, useMemo, useRef, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { driveApi, formatSize, groupByParent, rankOf, uploadToFolder } from '../lib/drive.js';
import { FileIcon, Glyph } from '../components/drive/DriveIcon.jsx';
import { displayName } from '../lib/fileKind.js';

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
  const [dragOver, setDragOver] = useState(false);
  const [open, setOpen] = useState(() => new Set()); // 펼친 폴더 (처음엔 맨 위 폴더만 보이고 모두 접힘)
  const [fileQuery, setFileQuery] = useState(''); // 파일이 많을 때 이름으로 찾기
  const toggle = (id, on) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (on ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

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
  // 폴더 나무: 하위 폴더가 있으면 ▸ 로 접고 펴기 (폴더 이름을 누르면 고르면서 펼침)
  const folderOptions = (parentId, depth) =>
    (children.get(parentId) ?? []).flatMap((f) => {
      const disabled = mode === 'upload' && !canUpload(f);
      const kids = (children.get(f.id) ?? []).length > 0;
      const isOpen = open.has(f.id);
      return [
        <div key={f.id} className="fpick-row" style={{ paddingLeft: depth * 14 }}>
          {kids ? (
            <button type="button" className={`fpick-twist ${isOpen ? 'open' : ''}`} onClick={() => toggle(f.id)} aria-label={`${f.name} ${isOpen ? '접기' : '펼치기'}`} aria-expanded={isOpen}>
              <Glyph name="chevron" size={16} />
            </button>
          ) : (
            <span className="fpick-twist" aria-hidden="true" />
          )}
          <button
            type="button"
            className={`fpick-folder ${folderId === f.id ? 'selected' : ''}`}
            disabled={disabled}
            title={disabled ? '이 폴더에는 올릴 권한이 없어요' : f.name}
            onClick={() => {
              setFolderId(f.id);
              setPicked(null);
              setFileQuery('');
              setError('');
              if (kids) toggle(f.id, true);
            }}
          >
            <Glyph name="folder" size={17} />
            <span className="fpick-name">{f.name}</span>
            {f.locked && <Glyph name="lock" size={14} className="fpick-lock" />}
          </button>
        </div>,
        ...(kids && isOpen ? folderOptions(f.id, depth + 1) : []),
      ];
    });

  const allFiles = contents.folderId === folderId ? contents.files : null;
  const q = fileQuery.trim().toLowerCase();
  const files = allFiles && q ? allFiles.filter((f) => f.name.toLowerCase().includes(q)) : allFiles;
  const FILE_SEARCH_FROM = 8; // 파일이 이만큼 넘으면 이름 찾기 칸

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

  const empty = (icon, text) => (
    <div className="fpick-empty">
      <Glyph name={icon} size={28} />
      <p>{text}</p>
    </div>
  );

  return (
    <Dialog title={title} onClose={onClose} wide className="fpick-dialog">
      <div className="fpick-seg" role="tablist" data-mode={mode}>
        {[
          ['pick', 'folder', '드라이브에서'],
          ['upload', 'upload', '내 컴퓨터에서'],
        ].map(([m, icon, label]) => (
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
            <Glyph name={icon} size={17} />
            {label}
          </button>
        ))}
      </div>

      <div className="fpick-body">
        <div className="fpick-folders" aria-label={mode === 'upload' ? '올릴 폴더' : '폴더'}>
          <p className="fpick-label">{mode === 'upload' ? '올릴 폴더' : '폴더'}</p>
          {!folders && !error && <p className="fpick-hint">불러오는 중…</p>}
          {folders && !folders.length && <p className="fpick-hint">볼 수 있는 폴더가 없어요</p>}
          {folders && folderOptions(null, 0)}
        </div>

        {mode === 'pick' ? (
          <div className="fpick-files" aria-label="파일">
            {!folderId && empty('folder', '왼쪽에서 폴더를 고르세요')}
            {allFiles && allFiles.length > FILE_SEARCH_FROM && (
              <label className="fpick-search">
                <Glyph name="search" size={16} />
                <input value={fileQuery} onChange={(e) => setFileQuery(e.target.value)} placeholder={`파일 ${allFiles.length}개에서 찾기`} aria-label="파일 이름으로 찾기" />
              </label>
            )}
            {folderId && !files && <p className="fpick-hint">불러오는 중…</p>}
            {contents.error && contents.folderId === folderId && <p className="form-error">{contents.error}</p>}
            {files && !files.length && !contents.error && empty(q ? 'search' : 'file', q ? '맞는 파일이 없어요' : '이 폴더에는 파일이 없어요')}
            {files?.map((f) => (
              <button key={f.id} type="button" className={`fpick-file ${picked?.id === f.id ? 'selected' : ''}`} onClick={() => setPicked(f)} aria-pressed={picked?.id === f.id}>
                <FileIcon name={f.name} size={18} />
                <span className="fpick-name">{displayName(f.name)}</span>
                <small>{formatSize(f.size)}</small>
                <span className="fpick-check" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="fpick-files">
            <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => setLocalFiles([...e.target.files])} />
            <button
              type="button"
              className={`fpick-drop ${dragOver ? 'over' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files.length) setLocalFiles([...e.dataTransfer.files]);
              }}
            >
              <Glyph name="upload" size={26} />
              <strong>파일을 끌어다 놓거나 눌러서 고르기</strong>
              <small>{folderId ? '고른 폴더에 올린 뒤 ' + verb + '해요' : '왼쪽에서 올릴 폴더를 먼저 골라 주세요 (편집 권한이 있는 폴더만)'}</small>
            </button>
            {localFiles.length > 0 && (
              <ul className="fpick-local">
                {localFiles.map((f) => (
                  <li key={`${f.name}-${f.size}`}>
                    <FileIcon name={f.name} size={18} />
                    <span className="fpick-name">{f.name}</span>
                    <small>{formatSize(f.size)}</small>
                  </li>
                ))}
              </ul>
            )}
            {progress !== null && (
              <div className="fpick-progress" aria-label={`올리는 중 ${Math.round(progress * 100)}%`}>
                <span style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
          </div>
        )}
      </div>

      {error && <p className="form-error">{error}</p>}
      <div className="fpick-footer">
        <span className="fpick-picked">{mode === 'pick' && picked ? displayName(picked.name) : mode === 'upload' && localFiles.length ? `${localFiles.length}개 파일` : ''}</span>
        <button type="button" className="fpick-cancel" onClick={onClose}>
          취소
        </button>
        {mode === 'pick' ? (
          <button type="button" className="fpick-primary" onClick={sharePicked} disabled={busy || !picked}>
            {verb}
          </button>
        ) : (
          <button type="button" className="fpick-primary" onClick={uploadAndShare} disabled={busy || !folderId || !localFiles.length}>
            {busy ? '올리는 중…' : `올리고 ${verb}`}
          </button>
        )}
      </div>
    </Dialog>
  );
}
