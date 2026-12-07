import { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { indexFile } from '../bot/botIndex.js';
import { api } from '../lib/api.js';
import { downloadFile, formatDate, formatSize } from '../lib/drive.js';
import { editorFor } from './registry.js';
import { useGoogleStatus } from '../google/googleCalendar.js';
import { FileIcon, Glyph } from '../components/drive/DriveIcon.jsx';
import EmptyState from './EmptyState.jsx';
import { SAVE, isSaveKey } from './shortcuts.js';
import './editors.css';

// [편집기 시험판 A] 탭 하나의 내용: 파일 보기·편집·저장
// 편집기 공통 약속 (props): blob(원래 내용), file, readOnly, saverRef, onDirty
//   - 고치면 onDirty() 를 부른다
//   - saverRef.current = async () => Blob  (지금 내용을 원래 형식의 파일로 만들어 돌려줌)
// focused: 지금 보고 있는 칸의 보이는 탭일 때만 true → Ctrl+S 는 이 탭만 저장
export default function FileViewer(props) {
  const editor = editorFor(props.file.name);
  if (editor?.google) {
    // 구글 문서는 내용을 받아 오지 않고 구글 편집 화면을 바로 띄운다 (GoogleDocFrame)
    const Frame = editor.Component;
    return (
      <Suspense fallback={<p className="muted viewer-message">여는 중…</p>}>
        <Frame file={props.file} token={props.token} canEdit={props.canEdit} visible={props.visible} />
      </Suspense>
    );
  }
  return editor ? <EditorHost {...props} editor={editor} /> : <NoPreview file={props.file} token={props.token} />;
}

const fileMeta = (file) => [formatSize(file.size), formatDate(file.updatedAt), file.uploadedBy?.nickname].filter(Boolean).join(' · ');

// gone: 이 파일이 원래 폴더 목록에서 사라짐 (옮겨졌거나 지워졌거나 권한이 바뀜) — 고치던 중이면 내용을 지키려고 편집기는 그대로 둠
function EditorHost({ file, editor, canEdit, token, focused, visible, onDirtyChange, gone, onOpenFile }) {
  const [blob, setBlob] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadKey, setLoadKey] = useState(0); // 바꾸면 내용을 다시 받아 편집기를 새로 그림
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [conflict, setConflict] = useState(false); // 저장하려는데 다른 곳에서 먼저 저장함 (409)
  const [known, setKnown] = useState(file.updatedAt); // 내가 본(또는 내가 저장한) 마지막 수정 시각 (판을 모를 때만 씀)
  const [openedVersion, setOpenedVersion] = useState(null); // 연 내용의 판 (화면 표시용, 저장 확인은 baseRef)
  const saverRef = useRef(null);
  const editsRef = useRef(0); // 고친 횟수 — 저장하는 동안 또 고쳤는지 알기 위해
  const baseRef = useRef(null); // 연 내용의 판 (서버가 X-File-Version 으로 알려 줌) → 그사이 누가 저장했으면 서버가 409
  const dirtyCbRef = useRef(onDirtyChange);
  const readOnly = !editor.canSave || !canEdit;
  // 다른 칸이나 다른 사람이 내용을 저장함 (목록을 다시 받아 알게 됨). 판으로 비교 — 이름 바꾸기·옮기기는 내용이 그대로라 알리지 않음
  const changedOutside = file.version && openedVersion ? file.version !== openedVersion : file.updatedAt > known;

  // 내용 받기: 60초짜리 서명 주소(S5)를 받아 그 주소에서 내용을 가져온다
  useEffect(() => {
    let cancelled = false;
    api(`/drive/files/${file.id}/link`, { method: 'POST', body: { inline: true }, token })
      .then(({ url }) => fetch(url))
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? `파일을 열지 못했어요 (${res.status})`);
        baseRef.current = res.headers.get('X-File-Version');
        return res.blob();
      })
      .then((b) => {
        if (cancelled) return;
        setOpenedVersion(baseRef.current);
        setBlob(b);
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, [file.id, token, loadKey]);

  // "저장 안 됨" 상태를 탭(● 표시)에 알림. 탭이 닫히면 false
  useEffect(() => {
    dirtyCbRef.current = onDirtyChange;
  });
  useEffect(() => {
    dirtyCbRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => dirtyCbRef.current?.(false), []);

  const onDirty = useCallback(() => {
    editsRef.current += 1;
    setDirty(true);
    setStatus('');
  }, []);

  const reload = () => {
    setConflict(false);
    setBlob(null);
    setLoadError('');
    setDirty(false);
    setStatus('');
    setKnown(file.updatedAt);
    setLoadKey((k) => k + 1);
  };

  const save = useCallback(async () => {
    if (readOnly || saving || !saverRef.current) return;
    setSaving(true);
    setConflict(false);
    setStatus('저장하는 중…');
    const editsAtStart = editsRef.current;
    try {
      const out = await saverRef.current();
      if (!out) throw new Error('저장할 내용을 만들지 못했어요.');
      // 본문 = 새 내용 그대로, 고친 판은 헤더로 (서버가 R2 로 바로 흘려 넣음)
      const res = await fetch(`/api/drive/files/${file.id}/content`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'X-Base-Version': baseRef.current ?? '', 'Content-Type': out.type || 'application/octet-stream' },
        body: out,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) setConflict(true);
      if (!res.ok) throw new Error(data.message ?? `저장하지 못했어요 (${res.status})`);
      baseRef.current = data.file.version;
      indexFile(token, { id: file.id, name: file.name, version: data.file.version }, out); // 봇이 읽을 글도 새 내용으로
      setOpenedVersion(data.file.version);
      setKnown(data.file.updatedAt);
      if (editsRef.current === editsAtStart) {
        setDirty(false);
        setStatus('저장했어요 ✓');
      } else {
        setStatus('저장했어요 — 저장하는 동안 고친 내용은 아직 저장 안 됨');
      }
    } catch (err) {
      if (!err.cancelled) console.error('[editor save]', err);
      setStatus(err.message);
    } finally {
      setSaving(false);
    }
  }, [readOnly, saving, file.id, file.name, token]);

  // Ctrl+S / ⌘S: 지금 보고 있는 탭만, 고친 게 있을 때만 저장. 저장 안 한 채로 브라우저 탭을 닫으면 한 번 묻게
  // capture(true): 편집기 라이브러리가 키를 먼저 가로채도 여기서 먼저 받음
  useEffect(() => {
    const onKey = (e) => {
      if (focused && isSaveKey(e)) {
        e.preventDefault();
        if (dirty) save();
      }
    };
    const onLeave = (e) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save, dirty, focused]);

  // 다른 곳에서 먼저 저장해 내 것을 저장할 수 없을 때: 내가 고친 내용을 따로 파일로 받아 둔다 (새 내용을 불러오면 사라지므로)
  const keepMine = async () => {
    try {
      const out = await saverRef.current?.();
      if (!out) return;
      const url = URL.createObjectURL(out);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name.replace(/(\.[^.]+)?$/, (ext) => ` (내 수정본)${ext}`);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      setStatus(err.message);
    }
  };

  const why = !editor.canSave ? '이 형식은 아직 보기만 돼요' : !canEdit ? '편집 권한이 없어 보기만 돼요' : '';
  const Editor = editor.Component;

  return (
    <div className="file-viewer">
      <header className="viewer-header">
        <span className="viewer-kind">{editor.label}</span>
        {why && <span className="viewer-meta">{why}</span>}
        <span className="viewer-meta hide-sm">{fileMeta(file)}</span>
        <span className="viewer-status" role="status">{dirty && !status ? '저장 안 됨' : status}</span>
        <div className="viewer-actions">
          {!readOnly && (
            <button type="button" className="primary" onClick={save} disabled={saving || !dirty || !blob} title={`저장 (${SAVE})`}>
              저장
            </button>
          )}
          {canEdit && onOpenFile && <GoogleCopyButton file={file} token={token} onDone={onOpenFile} onStatus={setStatus} />}
          <button type="button" className="icon-btn" aria-label="내려받기" onClick={() => downloadFile(file, token).catch((err) => setStatus(err.message))} title="내려받기">
            <Glyph name="download" size={20} />
          </button>
        </div>
      </header>
      {gone && (
        <p className="viewer-banner" role="status">
          이 파일이 원래 폴더에서 사라졌어요 (옮겨졌거나 지워졌거나 권한이 바뀜). 고친 내용이 있으면 저장을 눌러 보고, 안 되면 내용을 따로 옮겨 두세요.
        </p>
      )}
      {(changedOutside || conflict) && (
        <p className="viewer-banner" role="status">
          이 파일이 다른 곳(다른 칸이나 다른 사람)에서 저장됐어요.{dirty ? ' 지금 고친 내용과 겹칠 수 있어요.' : ''}{' '}
          {dirty && (
            <>
              <button type="button" className="link-button" onClick={keepMine}>내 고친 내용 따로 받기</button>
              {' · '}
            </>
          )}
          <button type="button" className="link-button" onClick={reload}>새 내용 불러오기</button>
          {dirty && <span className="muted"> (고친 내용은 사라져요)</span>}
        </p>
      )}

      <div className="viewer-body">
        {loadError && <p className="form-error viewer-message">{loadError}</p>}
        {!loadError && !blob && <p className="muted viewer-message">여는 중…</p>}
        {!loadError && blob && (
          <EditorBoundary key={loadKey}>
            <Suspense fallback={<p className="muted viewer-message">편집기를 불러오는 중…</p>}>
              <Editor blob={blob} file={file} readOnly={readOnly} saverRef={saverRef} onDirty={onDirty} visible={visible} />
            </Suspense>
          </EditorBoundary>
        )}
        {/* 저장하는 동안은 편집을 막음 (저장 중에 고친 내용이 "저장됨"으로 섞이지 않게) */}
        {saving && <div className="saving-shield" aria-hidden="true" />}
      </div>
    </div>
  );
}

// 워드·엑셀·PPT·CSV → 구글 문서 사본 만들기 (같은 폴더, 원본은 그대로) → 만든 사본을 새 탭으로
// 구글 연동이 켜져 있고 내 구글 계정을 드라이브 권한까지 연결했을 때만 보임
const CONVERT_LABEL = { docx: '구글 문서', xlsx: '구글 시트', csv: '구글 시트', pptx: '구글 슬라이드' };
function GoogleCopyButton({ file, token, onDone, onStatus }) {
  const google = useGoogleStatus();
  const [busy, setBusy] = useState(false);
  const ext = (/\.([^.]+)$/.exec(file.name)?.[1] ?? '').toLowerCase();
  const label = CONVERT_LABEL[ext];
  if (!label || !google?.account?.drive) return null;
  const run = async () => {
    setBusy(true);
    onStatus(`${label} 사본을 만드는 중…`);
    try {
      const { file: made } = await api(`/drive/files/${file.id}/to-google`, { method: 'POST', token });
      onStatus(`"${made.name}" 사본을 만들었어요.`);
      onDone({ ...made, folderId: made.folderId, updatedAt: new Date().toISOString() });
    } catch (err) {
      onStatus(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={run} disabled={busy} title={`${label}로 바꾼 사본을 같은 폴더에 만들어 여러 명이 같이 편집 (원본은 그대로)`}>
      {busy ? '바꾸는 중…' : `${label}로 편집`}
    </button>
  );
}

// 미리보기가 없는 종류 (zip·hwp·동영상 …): 정보 + 내려받기
function NoPreview({ file, token }) {
  const [error, setError] = useState('');
  return (
    <div className="file-viewer">
      <EmptyState icon={<FileIcon name={file.name} size={30} />} title={file.name} desc={`${fileMeta(file)} · 이 형식은 미리보기가 없어요`}>
        <button type="button" className="empty-state-btn primary" onClick={() => downloadFile(file, token).catch((err) => setError(err.message))}>
          <Glyph name="download" size={16} />
          내려받기
        </button>
      </EmptyState>
      {error && <p className="form-error empty-state-error">{error}</p>}
    </div>
  );
}

// 편집기 라이브러리가 이 파일을 못 읽고 멈추면 앱 전체가 하얗게 되지 않게 여기서 막는다
class EditorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('[editor]', error);
  }
  render() {
    if (this.state.error) {
      return <p className="form-error viewer-message">이 파일을 편집기에서 열지 못했어요. ⬇ 내려받기로 받아 주세요. ({String(this.state.error.message ?? this.state.error)})</p>;
    }
    return this.props.children;
  }
}
