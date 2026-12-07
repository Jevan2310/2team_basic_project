import { useEffect, useState } from 'react';
import { driveApi, formatDate } from '../../lib/drive.js';
import { displayName, isGoogleName } from '../../lib/fileKind.js';
import { FileIcon, Glyph } from './DriveIcon.jsx';
import EmptyState from '../../editors/EmptyState.jsx';

// 휴지통 (가운데 칸의 탭 하나로 열림): 복원(편집 권한) · 영구 삭제(관리 권한, 확인 창은 부른 쪽)
// 탐색기와 같은 결: 색 없는 Material 아이콘, 구글 문서는 이름 옆 "Google"
// 위쪽 오른쪽: 모두 복원 · 휴지통 비우기(관리 권한 있는 것만, 확인 창은 부른 쪽), 줄마다: 복원 · 영구 삭제 글자 버튼
export default function TrashView({ token, reloadKey, onRestore, onPurge, onRestoreAll, onEmpty }) {
  const [data, setData] = useState(null); // { key, folders, files } — key 로 "이번 불러오기" 결과인지 구분
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    driveApi
      .trash(token)
      .then((d) => {
        if (cancelled) return;
        setData({ key: reloadKey, ...d });
        setError(null);
      })
      .catch((err) => !cancelled && setError({ key: reloadKey, message: err.message }));
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  const rows = data ? [...data.folders.map((f) => ({ ...f, kind: 'folder' })), ...data.files.map((f) => ({ ...f, kind: 'file' }))] : [];

  const canEmpty = rows.filter((r) => r.canPurge).length; // 휴지통 비우기로 지울 수 있는 개수

  return (
    <div className="trash-view">
      <header className="trash-header">
        <div>
          <h2>휴지통</h2>
          <p>내가 편집할 수 있는 곳에서 지운 것만 보여요</p>
        </div>
        {rows.length > 0 && (
          <div className="trash-tools">
            <span className="trash-count">{rows.length}개</span>
            <button type="button" className="trash-tool" onClick={onRestoreAll}>
              <Glyph name="restore" size={17} />
              모두 복원
            </button>
            {canEmpty > 0 && (
              <button type="button" className="trash-tool danger" onClick={() => onEmpty(canEmpty)}>
                <Glyph name="deleteForever" size={17} />
                휴지통 비우기
              </button>
            )}
          </div>
        )}
      </header>
      {error && <p className="form-error drive-error">{error.message}</p>}
      {!error && !data && <p className="muted drive-loading">불러오는 중…</p>}
      {data && rows.length === 0 && (
        <EmptyState icon={<Glyph name="trash" size={30} />} title="휴지통이 비어 있어요" desc="지운 파일과 폴더는 여기에 모였다가 복원하거나 영구 삭제할 수 있어요." />
      )}
      {rows.length > 0 && (
        <div className="trash-list" role="table" aria-label="휴지통">
          <div className="trash-row trash-head" role="row">
            <span role="columnheader">이름</span>
            <span role="columnheader" className="hide-sm">원래 위치</span>
            <span role="columnheader" className="hide-sm">지운 사람</span>
            <span role="columnheader">지운 날짜</span>
            <span role="columnheader" aria-label="동작" />
          </div>
          {rows.map((item) => (
            <div key={`${item.kind}-${item.id}`} className="trash-row" role="row">
              <span className="trash-name" role="cell">
                {item.kind === 'folder' ? <Glyph name="folder" size={18} /> : <FileIcon name={item.name} size={18} />}
                <span className="trash-name-text" title={item.name}>
                  {displayName(item.name)}
                </span>
                {item.kind === 'file' && isGoogleName(item.name) && <span className="trash-tag">Google</span>}
              </span>
              <span className="hide-sm trash-sub" role="cell">
                {item.from}
              </span>
              <span className="hide-sm trash-sub" role="cell">
                {item.deletedBy ?? '—'}
              </span>
              <span className="trash-sub" role="cell">
                {formatDate(item.deletedAt)}
              </span>
              <span className="trash-actions" role="cell">
                <button type="button" className="trash-act" onClick={() => onRestore(item)} aria-label={`${item.name} 복원`}>
                  복원
                </button>
                {item.canPurge && (
                  <button type="button" className="trash-act danger" onClick={() => onPurge(item)} aria-label={`${item.name} 영구 삭제`}>
                    영구 삭제
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
