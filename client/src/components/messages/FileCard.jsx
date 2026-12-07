import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { socket } from '../../lib/socket.js';
import { driveApi, formatSize } from '../../lib/drive.js';
import { useChatWidget } from '../../chat/useChatWidget.js';
import Icon from '../common/Icon.jsx';

// 채팅 파일 카드 (11단계): 메시지에는 파일 id 만 들어 있고, 이름·크기는 "보는 사람" 권한으로 서버에 물어본다
// → 볼 권한이 없거나 지워진 파일이면 🔒 (공유한 사람 권한으로 보여 주지 않음)
// 같은 파일 카드가 여러 개여도 한 번만 묻도록 결과를 모아 두고, 드라이브가 바뀌면(이름·이동·삭제·권한) 다시 묻는다
const cache = new Map(); // '로그인 토큰:fileId' → Promise<{ file } | { locked } | { error }> (사람이 바뀌면 다른 결과)
let version = 0;
const listeners = new Set();
socket.on('drive:changed', () => {
  cache.clear();
  version += 1;
  listeners.forEach((fn) => fn());
});
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function loadCard(fileId, token) {
  const k = `${token}:${fileId}`;
  if (!cache.has(k)) {
    cache.set(
      k,
      driveApi
        .fileCard(fileId, token)
        .then(({ file }) => ({ file }))
        .catch((err) => {
          if (err.status === 404 || err.status === 403) return { locked: true };
          cache.delete(k); // 서버·연결 오류는 다음에 다시 물어봄
          return { error: err.message };
        }),
    );
  }
  return cache.get(k);
}

// 휴대폰은 채팅 팝업이 화면 전체라, 파일을 열면 팝업을 내려 드라이브가 보이게
const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

export default function FileCard({ fileId }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const { close } = useChatWidget();
  const ver = useSyncExternalStore(subscribe, () => version);
  const [state, setState] = useState({ key: null, value: null }); // key 로 "이번 요청" 결과인지 구분
  const key = `${fileId}:${ver}`;

  useEffect(() => {
    if (!fileId) return undefined;
    let cancelled = false;
    loadCard(fileId, token).then((value) => !cancelled && setState({ key: `${fileId}:${ver}`, value }));
    return () => {
      cancelled = true;
    };
  }, [fileId, token, ver]);

  const value = state.key === key ? state.value : null;
  if (!fileId || value?.locked) {
    return (
      <span className="file-card locked">
        <span className="file-card-icon" aria-hidden="true"><Icon name="lock" size={22} /></span>
        <span className="file-card-text">
          <strong>볼 수 없는 파일</strong>
          <small>권한이 없거나 지워진 파일이에요</small>
        </span>
      </span>
    );
  }
  if (!value) return <span className="file-card muted">파일 정보를 불러오는 중…</span>;
  if (value.error) return <span className="file-card muted">파일 정보를 불러오지 못했어요</span>;

  const { file } = value;
  const open = (e) => {
    e.stopPropagation(); // 말풍선 메뉴가 열리지 않게
    if (isPhone()) close();
    navigate(`/drive/${file.folderId}?file=${file.id}`);
  };
  return (
    <span className="file-card">
      <span className="file-card-icon" aria-hidden="true"><Icon name="file" size={22} /></span>
      <span className="file-card-text">
        <strong title={file.name}>{file.name}</strong>
        <small>
          {formatSize(file.size)}
          {file.folderName && ` · ${file.folderName}`}
        </small>
      </span>
      <button type="button" className="file-card-open" onClick={open} onKeyDown={(e) => e.stopPropagation()}>
        열기
      </button>
    </span>
  );
}
