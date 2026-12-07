import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { socket } from '../../lib/socket.js';
import { driveApi } from '../../lib/drive.js';
import Icon from '../common/Icon.jsx';

// 채팅 폴더 카드 (초안): 파일 카드와 같은 원칙 — 메시지에는 폴더 id 만 있고,
// 이름·하위 개수는 "보는 사람" 권한으로 서버에 다시 묻는다 → 못 보는 폴더면 🔒 (공유한 사람 권한으로 보여 주지 않음)
export default function FolderCard({ folderId }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [ver, setVer] = useState(0);
  const [state, setState] = useState({ key: null, value: null });
  const key = `${folderId}:${ver}`;

  // 드라이브가 바뀌면(이름·이동·삭제·권한) 다시 묻기
  useEffect(() => {
    const bump = () => setVer((v) => v + 1);
    socket.on('drive:changed', bump);
    return () => socket.off('drive:changed', bump);
  }, []);

  useEffect(() => {
    if (!folderId) return undefined;
    let cancelled = false;
    const k = `${folderId}:${ver}`;
    driveApi
      .contents(folderId, token)
      .then((data) => ({ data }))
      .catch((err) => (err.status === 404 || err.status === 403 ? { locked: true } : { error: err.message }))
      .then((value) => !cancelled && setState({ key: k, value }));
    return () => {
      cancelled = true;
    };
  }, [folderId, token, ver]);

  const value = state.key === key ? state.value : null;
  if (!folderId || value?.locked) {
    return (
      <span className="file-card locked">
        <span className="file-card-icon" aria-hidden="true"><Icon name="lock" size={22} /></span>
        <span className="file-card-text">
          <strong>볼 수 없는 폴더</strong>
          <small>권한이 없거나 지워진 폴더예요</small>
        </span>
      </span>
    );
  }
  if (!value) return <span className="file-card muted">폴더 정보를 불러오는 중…</span>;
  if (value.error) return <span className="file-card muted">폴더 정보를 불러오지 못했어요</span>;

  const { folder, path, folders, files } = value.data;
  const where = path.slice(0, -1).map((p) => p.name).join(' / ');
  const open = (e) => {
    e.stopPropagation(); // 말풍선 메뉴가 열리지 않게
    navigate(`/drive/${folder.id}`);
  };
  return (
    <span className="file-card folder-card">
      <span className="file-card-icon" aria-hidden="true"><Icon name="folder" size={22} /></span>
      <span className="file-card-text">
        <strong title={folder.name}>{folder.name}</strong>
        <small>
          {where && `${where} · `}폴더 {folders.length} · 파일 {files.length}
        </small>
      </span>
      <button type="button" className="file-card-open" onClick={open} onKeyDown={(e) => e.stopPropagation()}>
        열기
      </button>
    </span>
  );
}
