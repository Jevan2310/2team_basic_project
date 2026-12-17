import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { socket, emitAck } from '../lib/socket.js';
import { driveApi, groupByParent } from '../lib/drive.js';
import { DRAG_FILE, DRAG_FOLDER } from '../lib/drag.js';
import Icon from '../components/common/Icon.jsx';
import { useUnread } from '../notifications/useUnread.js';

// 메인 화면 오른쪽 📁 드라이브 패널 (초안): 대화 옆에 붙어서 메시지를 가리지 않는다.
// 파일·폴더를 채팅창으로 끌어다 놓으면 카드로 공유 (휴대폰·끌기가 어려우면 "공유" 버튼)
// 보이는 폴더·파일은 내 권한 그대로, 카드는 받는 사람 권한으로 다시 확인된다
export default function DrivePanel({ roomId, roomName }) {
  const { token } = useAuth();
  const [tree, setTree] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const [files, setFiles] = useState({}); // folderId → 파일 목록 | 'loading'
  const { notify } = useUnread(); // 공유 결과는 앱 알림 줄로 (2026-12-16)

  const loadTree = useCallback(() => {
    driveApi
      .tree(token)
      .then((d) => setTree(d.folders))
      .catch((e) => setError(e.message));
  }, [token]);
  useEffect(() => {
    loadTree();
  }, [loadTree]);

  const loadFiles = useCallback(
    (folderId) => {
      setFiles((prev) => ({ ...prev, [folderId]: prev[folderId] ?? 'loading' }));
      driveApi
        .contents(folderId, token)
        .then((d) => setFiles((prev) => ({ ...prev, [folderId]: d.files })))
        .catch(() => setFiles((prev) => ({ ...prev, [folderId]: [] })));
    },
    [token],
  );

  // 드라이브가 바뀌면 트리와 열어 둔 폴더를 다시
  useEffect(() => {
    const onChanged = () => {
      loadTree();
      setFiles({});
      open.forEach((id) => loadFiles(id));
    };
    socket.on('drive:changed', onChanged);
    return () => socket.off('drive:changed', onChanged);
  }, [loadTree, loadFiles, open]);

  const byParent = useMemo(() => groupByParent(tree ?? []), [tree]);
  const roots = useMemo(() => {
    const ids = new Set((tree ?? []).map((f) => f.id));
    return (tree ?? []).filter((f) => f.parentId === null || !ids.has(f.parentId));
  }, [tree]);

  const toggle = (id) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        loadFiles(id);
      }
      return next;
    });
  };

  const share = async (event, data, label) => {
    if (!roomId) return;
    const result = await emitAck(event, { roomId, ...data });
    notify(result.ok ? { content: `${label}을(를) ${roomName}에 공유했어요` } : { content: result.message, kind: 'error' });
  };

  const renderFolder = (f, depth) => {
    const isOpen = open.has(f.id);
    const children = byParent.get(f.id) ?? [];
    const list = files[f.id];
    return (
      <li key={`d${f.id}`}>
        {/* 폴더 줄 아무 데나 누르면 펼치고 접기 (2026-12-16: 화살표만 눌러야 해서 누를 곳이 작았음). 끌기 · 공유 버튼은 그대로 */}
        <div
          className="dp-row dp-folder"
          style={{ paddingLeft: 8 + depth * 14 }}
          role="button"
          tabIndex={0}
          aria-expanded={isOpen}
          aria-label={`${f.name} 폴더 ${isOpen ? '접기' : '펼치기'}`}
          onClick={() => toggle(f.id)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            toggle(f.id);
          }}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_FOLDER, JSON.stringify({ folderId: f.id, name: f.name }));
            e.dataTransfer.effectAllowed = 'copy';
          }}
          title="채팅창으로 끌어다 놓으면 폴더 카드로 공유"
        >
          <span className={`dp-toggle ${isOpen ? '' : 'closed'}`} aria-hidden="true">
            <Icon name="chevron-down" size={14} />
          </span>
          <Icon name="folder" size={16} className="dp-ico" />
          <span className="dp-name">{f.name}</span>
          {roomId && (
            <button
              type="button"
              className="dp-share"
              onClick={(e) => {
                e.stopPropagation(); // 공유만 하고 폴더는 그대로
                share('message:share-folder', { folderId: f.id }, `${f.name}`);
              }}
            >
              공유
            </button>
          )}
        </div>
        {isOpen && (
          <ul>
            {children.map((c) => renderFolder(c, depth + 1))}
            {list === 'loading' && <li className="dp-empty" style={{ paddingLeft: 30 + depth * 14 }}>불러오는 중…</li>}
            {Array.isArray(list) &&
              list.map((file) => (
                <li key={`f${file.id}`}>
                  <div
                    className="dp-row file"
                    style={{ paddingLeft: 26 + depth * 14 }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_FILE, JSON.stringify({ fileId: file.id, folderId: f.id, name: file.name }));
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title="채팅창으로 끌어다 놓으면 파일 카드로 공유"
                  >
                    <Icon name="file" size={16} className="dp-ico" />
                    <span className="dp-name">{file.name}</span>
                    {roomId && (
                      <button type="button" className="dp-share" onClick={() => share('message:share-file', { fileId: file.id }, file.name)}>
                        공유
                      </button>
                    )}
                  </div>
                </li>
              ))}
            {Array.isArray(list) && list.length === 0 && children.length === 0 && (
              <li className="dp-empty" style={{ paddingLeft: 30 + depth * 14 }}>비어 있어요</li>
            )}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="drive-panel">
      {/* 안내: 마우스(끌기) / 휴대폰 · 터치(공유 버튼)에 맞게 하나만 보임 (CSS) */}
      <p className="dp-help">
        <span className="dp-help-mouse">
          파일·폴더를 <strong>왼쪽 대화창으로 끌어다 놓거나</strong> [공유]를 누르면 카드로 공유돼요.
        </span>
        <span className="dp-help-touch">
          파일·폴더 옆 <strong>[공유]</strong>를 누르면 이 방에 카드로 공유돼요. 폴더 줄을 누르면 안이 펼쳐져요.
        </span>{' '}
        받는 사람은 <strong>자기 권한</strong>으로만 열 수 있어요.
      </p>
      {error && <p className="form-error">{error}</p>}
      {!tree && !error && <p className="muted dp-empty">불러오는 중…</p>}
      {tree && roots.length === 0 && <p className="muted dp-empty">볼 수 있는 폴더가 없어요</p>}
      <ul className="dp-tree">{roots.map((f) => renderFolder(f, 0))}</ul>
      <Link to="/drive" className="dp-open">드라이브 · 편집기 페이지로 →</Link>
    </div>
  );
}
