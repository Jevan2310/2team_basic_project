import { useCallback, useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { api } from '../lib/api.js';

// 구글 문서 "공유" 창 (만든 사람만) — 구글 공유 창과 같은 내용을 TeamTalk 안에서
// (구글 편집 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서, 서버가 구글 API 로 대신 바꾼다. 구글 권한이 그대로 기준)
//   ① 사용자 추가: TeamTalk 사람을 이름으로 골라 + 뷰어·댓글 작성자·편집자 (+ 알림 메일)
//      공유되는 이메일은 서버가 정함: 그 사람이 연결한 구글 계정 > 프로필의 구글 메일 (없으면 고를 수 없음)
//   ② 액세스 권한이 있는 사용자: 권한 바꾸기·삭제 (관리자는 언제나 편집자)
//   ③ 일반 액세스: 제한됨 / 링크가 있는 모든 사용자 + 권한
const ROLE_LABEL = { owner: '소유자', writer: '편집자', commenter: '댓글 작성자', reader: '뷰어' };
const ROLES = ['reader', 'commenter', 'writer'];

export default function GoogleShareDialog({ file, token, onClose }) {
  const [data, setData] = useState(null); // { people, link, members }
  const [loadError, setLoadError] = useState('');
  const [pick, setPick] = useState(''); // 고른 사람 userId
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

  // 부서별로 묶은 고르기 목록 (이미 공유된 사람은 뺌)
  const groups = new Map();
  for (const m of data?.members ?? []) {
    if (m.shared) continue;
    const key = m.department ?? '부서 없음';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const picked = (data?.members ?? []).find((m) => String(m.userId) === pick);

  const add = (e) => {
    e.preventDefault();
    if (!picked) return;
    run(async () => {
      await api(`${base}/shares`, { method: 'POST', token, body: { userId: picked.userId, role: picked.isAdmin ? 'writer' : role, notify } });
      setPick('');
    }, `${picked.nickname}님을 ${ROLE_LABEL[picked.isAdmin ? 'writer' : role]}(으)로 추가했어요.`);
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
          <select className="gshare-pick" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="추가할 사람">
            <option value="">사용자 추가 — 이름 고르기</option>
            {[...groups].map(([dept, list]) => (
              <optgroup key={dept} label={dept}>
                {list.map((m) => (
                  <option key={m.userId} value={m.userId} disabled={!m.email}>
                    {m.nickname}
                    {m.isAdmin ? ' (관리자)' : ''}
                    {m.email ? '' : ' — 구글 메일 없음'}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select value={picked?.isAdmin ? 'writer' : role} disabled={picked?.isAdmin} onChange={(e) => setRole(e.target.value)} aria-label="권한">
            {ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
          <label className="gshare-notify">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> 알림 메일
          </label>
          <button type="submit" className="primary" disabled={busy || !picked?.email}>추가</button>
        </form>
        {picked && (
          <small className="muted gshare-to">
            {picked.email
              ? `${picked.email} 로 공유돼요 (${picked.emailFrom === 'google' ? 'TeamTalk 에 연결한 구글 계정' : '프로필의 구글 메일'})`
              : `${picked.nickname}님은 구글 메일이 없어요. 프로필에 구글 메일을 넣거나 구글 계정을 연결해 달라고 해 주세요.`}
          </small>
        )}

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
