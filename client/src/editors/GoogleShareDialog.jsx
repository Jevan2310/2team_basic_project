import { useCallback, useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { api } from '../lib/api.js';

// 구글 문서 "공유" 창 (만든 사람만) — 구글 공유 창과 같은 내용을 TeamTalk 안에서
// (구글 편집 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서, 서버가 구글 API 로 대신 바꾼다. 구글 권한이 그대로 기준)
//   ① 사용자 추가: 이메일(또는 TeamTalk 팀원 고르기) + 뷰어·댓글 작성자·편집자 (+ 알림 메일)
//   ② 액세스 권한이 있는 사용자: 권한 바꾸기·삭제 (관리자는 언제나 편집자)
//   ③ 일반 액세스: 제한됨 / 링크가 있는 모든 사용자 + 권한
const ROLE_LABEL = { owner: '소유자', writer: '편집자', commenter: '댓글 작성자', reader: '뷰어' };
const ROLES = ['reader', 'commenter', 'writer'];

export default function GoogleShareDialog({ file, token, onClose }) {
  const [data, setData] = useState(null); // { people, link, members }
  const [loadError, setLoadError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('writer');
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const base = `/drive/files/${file.id}/google`;
  const load = useCallback(
    () =>
      api(`${base}/shares`, { token })
        .then((d) => {
          setData(d);
          setLoadError('');
        })
        .catch((err) => setLoadError(err.message)),
    [base, token],
  );
  useEffect(() => {
    load();
  }, [load]);

  // 버튼 하나 누를 때마다: 하는 동안 막고, 끝나면 구글에서 목록을 새로 받음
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

  const shared = new Set((data?.people ?? []).map((p) => (p.email ?? '').toLowerCase()));
  const pickable = (data?.members ?? []).filter((m) => !shared.has(m.email.toLowerCase()));

  const add = (e) => {
    e.preventDefault();
    const target = email.trim();
    if (!target) return;
    run(async () => {
      await api(`${base}/shares`, { method: 'POST', token, body: { email: target, role, notify } });
      setEmail('');
    }, `${target} 님을 ${ROLE_LABEL[role]}(으)로 추가했어요.`);
  };
  const changeRole = (p, next) => run(() => api(`${base}/shares/${encodeURIComponent(p.id)}`, { method: 'PATCH', token, body: { role: next } }), `${p.email ?? p.name} → ${ROLE_LABEL[next]}`);
  const remove = (p) => run(() => api(`${base}/shares/${encodeURIComponent(p.id)}`, { method: 'DELETE', token }), `${p.email ?? p.name} 님을 뺐어요.`);
  const setLink = (next) =>
    run(() => api(`${base}/link`, { method: 'PUT', token, body: { role: next } }), next ? `링크가 있는 모든 사용자 · ${ROLE_LABEL[next]}` : '일반 액세스: 제한됨');

  const who = (p) => {
    if (p.type === 'domain') return `도메인 ${p.name ?? ''}`;
    const main = p.teamtalkName ?? p.name ?? p.email ?? '알 수 없음';
    return (
      <>
        <strong>{main}</strong>
        {p.isAdmin && <span className="gshare-tag">관리자</span>}
        {p.email && main !== p.email && <small className="muted"> {p.email}</small>}
      </>
    );
  };

  return (
    <Dialog title={`"${file.name.replace(/\.(gdoc|gsheet|gslides)$/i, '')}" 공유`} onClose={onClose} wide>
      <div className="dialog-form gshare">
        <form className="gshare-add" onSubmit={add}>
          <input
            type="email"
            list={`gshare-members-${file.id}`}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="사용자 추가 (이메일, 팀원은 목록에서 고르기)"
            maxLength={254}
            aria-label="추가할 사람 이메일"
          />
          <datalist id={`gshare-members-${file.id}`}>
            {pickable.map((m) => (
              <option key={m.email} value={m.email}>{`${m.nickname}${m.isAdmin ? ' (관리자)' : ''}`}</option>
            ))}
          </datalist>
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="권한">
            {ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
          <label className="gshare-notify">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> 알림 메일
          </label>
          <button type="submit" className="primary" disabled={busy || !email.trim()}>추가</button>
        </form>

        <section>
          <h4>액세스 권한이 있는 사용자</h4>
          {loadError && <p className="form-error">{loadError}</p>}
          {!data && !loadError && <p className="muted">불러오는 중…</p>}
          {data && (
            <ul className="gshare-list">
              {data.people.map((p) => (
                <li key={p.id}>
                  <span className="gshare-who">{who(p)}</span>
                  {p.isOwner ? (
                    <span className="gshare-role">소유자</span>
                  ) : p.isAdmin ? (
                    <span className="gshare-role" title="관리자는 언제나 편집자예요">편집자 (고정)</span>
                  ) : (
                    <>
                      <select value={p.role} disabled={busy} onChange={(e) => changeRole(p, e.target.value)} aria-label="권한">
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                        ))}
                      </select>
                      <button type="button" className="link-button" disabled={busy} onClick={() => remove(p)}>삭제</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h4>일반 액세스</h4>
          {data && (
            <div className="gshare-link">
              <span aria-hidden="true">{data.link ? '🌐' : '🔒'}</span>
              <select value={data.link ? 'anyone' : 'restricted'} disabled={busy} onChange={(e) => setLink(e.target.value === 'anyone' ? 'reader' : null)} aria-label="일반 액세스">
                <option value="restricted">제한됨</option>
                <option value="anyone">링크가 있는 모든 사용자</option>
              </select>
              {data.link && (
                <select value={data.link.role} disabled={busy} onChange={(e) => setLink(e.target.value)} aria-label="링크 권한">
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                  ))}
                </select>
              )}
              <small className="muted">
                {data.link ? '링크가 있는 인터넷상의 모든 사용자가 열 수 있어요' : '액세스 권한이 있는 사용자만 링크로 열 수 있어요'}
              </small>
            </div>
          )}
        </section>

        <p className="muted gshare-note">구글 권한 그대로예요. 구글 화면에서 바꾼 것도 여기에 보여요. 관리자는 언제나 편집자예요.</p>
        {message && <p className="gshare-ok" role="status">{message}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" className="primary" onClick={onClose}>완료</button>
        </div>
      </div>
    </Dialog>
  );
}
