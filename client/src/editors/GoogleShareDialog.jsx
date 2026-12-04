import { useCallback, useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { api } from '../lib/api.js';
import { SHARE_MODES } from './googleShare.js';

// 구글 문서 "공유 관리" 창 (만든 사람만). 구글 편집 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서 여기서 대신 한다
// ① 공유 방식: 팀원 공유를 TeamTalk 권한대로 자동 (폴더 권한 따름 / 모두 보기만 / 나만). 관리자는 언제나 편집
// ② 현재 구글 공유 목록: 주인 · TeamTalk 자동(팀원) · 직접 추가
// ③ 직접 추가: 팀 밖 사람 이메일 + 보기·댓글·편집 (+ 알림 메일). 직접 추가한 것만 바꾸거나 뺄 수 있음
const ROLE_LABEL = { owner: '주인', writer: '편집', commenter: '댓글', reader: '보기' };
const KIND_LABEL = { owner: '주인', teamtalk: 'TeamTalk 자동', direct: '직접 추가' };

export default function GoogleShareDialog({ file, token, mode: initialMode, onModeChange, onClose }) {
  const [data, setData] = useState(null); // { mode, shares }
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('reader');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const base = `/drive/files/${file.id}/google`;
  const load = useCallback(
    () =>
      api(`${base}/shares`, { token })
        .then((d) => {
          setData(d);
          setMode(d.mode);
          setLoadError('');
        })
        .catch((err) => setLoadError(err.message)),
    [base, token],
  );
  useEffect(() => {
    load();
  }, [load]);

  // 버튼 하나 누를 때마다: 하는 동안 막고, 끝나면 목록을 새로 받음
  const run = async (work, done) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      if (done) setMessage(done);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (next) =>
    run(async () => {
      await api(base, { method: 'PATCH', token, body: { mode: next } });
      setMode(next);
      onModeChange?.(next);
    }, `공유 방식: ${SHARE_MODES.find((m) => m.value === next)?.label}`);

  const add = (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    run(async () => {
      await api(`${base}/shares`, { method: 'POST', token, body: { email: email.trim(), role, notify } });
      setEmail('');
    }, `${email.trim()} 에게 ${ROLE_LABEL[role]} 권한으로 공유했어요.`);
  };
  const changeRole = (s, next) => run(() => api(`${base}/shares/${encodeURIComponent(s.id)}`, { method: 'PATCH', token, body: { role: next } }), `${s.email ?? s.name} → ${ROLE_LABEL[next]}`);
  const remove = (s) => run(() => api(`${base}/shares/${encodeURIComponent(s.id)}`, { method: 'DELETE', token }), `${s.email ?? s.name} 공유를 뺐어요.`);

  const who = (s) => {
    if (s.type === 'anyone') return '링크가 있는 모든 사람';
    if (s.type === 'domain') return `도메인 ${s.name ?? ''}`;
    return s.teamtalkName ? `${s.teamtalkName} (${s.email ?? s.name ?? ''})` : (s.name && s.email ? `${s.name} (${s.email})` : (s.email ?? s.name ?? '알 수 없음'));
  };

  return (
    <Dialog title={`공유 관리 — ${file.name}`} onClose={onClose} wide>
      <div className="dialog-form gshare">
        <section>
          <h4>팀원 공유 (TeamTalk 자동)</h4>
          <div className="gshare-modes" role="radiogroup" aria-label="공유 방식">
            {SHARE_MODES.map((m) => (
              <label key={m.value} className={mode === m.value ? 'on' : ''}>
                <input type="radio" name="gshare-mode" checked={mode === m.value} disabled={busy} onChange={() => changeMode(m.value)} />
                <strong>{m.label}</strong>
                <small className="muted">{m.hint}</small>
              </label>
            ))}
          </div>
          <p className="muted gshare-note">관리자는 공유 방식과 상관없이 언제나 편집할 수 있어요. 팀원은 TeamTalk 에서 열 때 자동으로 공유돼요.</p>
        </section>

        <section>
          <h4>지금 공유된 사람</h4>
          {loadError && <p className="form-error">{loadError}</p>}
          {!data && !loadError && <p className="muted">불러오는 중…</p>}
          {data && (
            <ul className="gshare-list">
              {data.shares.map((s) => (
                <li key={s.id}>
                  <span className="gshare-who">{who(s)}</span>
                  <span className={`gshare-kind ${s.kind}`}>{KIND_LABEL[s.kind]}</span>
                  {s.kind === 'direct' ? (
                    <>
                      <select value={s.role} disabled={busy} onChange={(e) => changeRole(s, e.target.value)} aria-label="권한">
                        {['reader', 'commenter', 'writer'].map((r) => (
                          <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                        ))}
                      </select>
                      <button type="button" className="link-button" disabled={busy} onClick={() => remove(s)}>빼기</button>
                    </>
                  ) : (
                    <span className="gshare-role">{ROLE_LABEL[s.role] ?? s.role}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h4>팀 밖 사람 추가</h4>
          <form className="gshare-add" onSubmit={add}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="이메일 (구글 계정)" maxLength={254} aria-label="이메일" />
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="권한">
              <option value="reader">보기</option>
              <option value="commenter">댓글</option>
              <option value="writer">편집</option>
            </select>
            <label className="gshare-notify">
              <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> 알림 메일
            </label>
            <button type="submit" className="primary" disabled={busy || !email.trim()}>추가</button>
          </form>
        </section>

        {message && <p className="gshare-ok" role="status">{message}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Dialog>
  );
}
