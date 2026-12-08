import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import Dialog from '../components/common/Dialog.jsx';
import Avatar from '../components/users/Avatar.jsx';

// 단체 채팅 초대 창: 사람 목록(이름·부서로 찾기)에서 여러 명 골라 한 번에 초대.
// 이미 이 방에 있는 사람(memberIds)과 나는 목록에서 뺀다. 봇은 서버 사람 목록에 원래 없음.
// onInvite(userIds) → { ok, invited?, message? } (useRoomMessages.invite). 성공하면 창을 닫는다.
export default function InviteDialog({ roomName, memberIds, onInvite, onClose }) {
  const { token, user: me } = useAuth();
  const [people, setPeople] = useState(null); // null = 불러오는 중
  const [loadError, setLoadError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/users', { token })
      .then((d) => !cancelled && setPeople(d.users))
      .catch((e) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [token]);

  // 초대할 수 있는 사람 = 전체 - 나 - 이미 참여한 사람. 찾기 글자는 이름·부서에 들어 있으면 보여 줌
  const candidates = useMemo(() => {
    const inRoom = new Set(memberIds);
    return (people ?? []).filter((p) => p.id !== me.id && !inRoom.has(p.id));
  }, [people, memberIds, me.id]);
  const word = keyword.trim().toLowerCase();
  const shown = word ? candidates.filter((p) => `${p.nickname} ${p.department ?? ''}`.toLowerCase().includes(word)) : candidates;

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async (e) => {
    e.preventDefault();
    if (!picked.size || sending) return;
    setSending(true);
    setError('');
    const result = await onInvite([...picked]);
    setSending(false);
    if (result.ok) onClose();
    else setError(result.message);
  };

  // 고른 사람 이름 (아래 버튼 위에 한 줄로)
  const pickedNames = candidates.filter((p) => picked.has(p.id)).map((p) => p.nickname);

  return (
    <Dialog title="단체 채팅 초대" className="invite-dialog" onClose={() => !sending && onClose()}>
      <form className="invite" onSubmit={submit}>
        <p className="muted invite-room">
          <strong>{roomName}</strong>에 초대할 사람을 골라 주세요.
        </p>
        <input
          className="invite-search"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="이름이나 부서로 찾기"
          aria-label="초대할 사람 찾기"
          autoFocus
        />
        <div className="invite-list" role="group" aria-label="초대할 사람">
          {people === null && !loadError && <p className="muted invite-empty">불러오는 중…</p>}
          {loadError && <p className="form-error invite-empty">{loadError}</p>}
          {people !== null && shown.length === 0 && (
            <p className="muted invite-empty">{candidates.length === 0 ? '모두 이미 참여하고 있어요.' : '찾는 사람이 없어요.'}</p>
          )}
          {shown.map((p) => (
            <label key={p.id} className={`invite-person ${picked.has(p.id) ? 'picked' : ''}`}>
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <Avatar user={p} size={32} />
              <span className="person-text">
                <span className="person-name">{p.nickname}</span>
                {p.department && <span className="person-dept">{p.department}</span>}
              </span>
            </label>
          ))}
        </div>
        {pickedNames.length > 0 && (
          <p className="invite-picked" aria-live="polite">
            {pickedNames.length <= 3 ? pickedNames.join(', ') : `${pickedNames.slice(0, 3).join(', ')} 외 ${pickedNames.length - 3}명`}
          </p>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={sending}>취소</button>
          <button type="submit" className="primary" disabled={!picked.size || sending}>
            {sending ? '초대하는 중…' : picked.size ? `${picked.size}명 초대` : '초대'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
