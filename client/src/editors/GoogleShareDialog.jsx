import { useCallback, useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import { api } from '../lib/api.js';

// 구글 문서 "공유" 창 (만든 사람만) — 구글 공유 창과 같은 내용을 TeamTalk 안에서
// (구글 편집 화면 안의 공유 버튼은 TeamTalk 안에서 막혀 있어서, 서버가 구글 API 로 대신 바꾼다. 구글 권한이 그대로 기준)
//   ① 사람 추가: TeamTalk 사람을 이름으로 찾아 골라 + 뷰어·댓글 작성자·편집자 (+ 알림 메일)
//      공유되는 이메일은 서버가 정함: 그 사람이 연결한 구글 계정 > 프로필의 구글 메일 (없으면 고를 수 없음)
//   ② 액세스 권한이 있는 사용자: 권한 바꾸기 · 액세스 권한 삭제 (관리자는 언제나 편집자)
//   ③ 일반 액세스: 제한됨 / 링크가 있는 모든 사용자 + 권한
const ROLE_LABEL = { owner: '소유자', writer: '편집자', commenter: '댓글 작성자', reader: '뷰어' };
const ROLES = ['reader', 'commenter', 'writer'];
const REMOVE = '__remove__';

export default function GoogleShareDialog({ file, token, url, onClose }) {
  const [data, setData] = useState(null); // { people, link, members }
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [picked, setPicked] = useState(null); // 고른 사람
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

  const q = query.trim().toLowerCase();
  const candidates = (data?.members ?? []).filter(
    (m) => !m.shared && (!q || m.nickname.toLowerCase().includes(q) || (m.department ?? '').toLowerCase().includes(q) || (m.email ?? '').toLowerCase().includes(q)),
  );

  const pick = (m) => {
    if (!m.email) return;
    setPicked(m);
    setRole('writer');
    setQuery('');
    setListOpen(false);
  };
  const add = () =>
    run(async () => {
      await api(`${base}/shares`, { method: 'POST', token, body: { userId: picked.userId, role: picked.isAdmin ? 'writer' : role, notify } });
      setPicked(null);
    }, `${picked.nickname}님에게 공유했어요.`);
  const changeRole = (p, next) =>
    next === REMOVE
      ? run(() => api(`${base}/shares/${encodeURIComponent(p.id)}`, { method: 'DELETE', token }), `${nameOf(p)}님의 액세스 권한을 삭제했어요.`)
      : run(() => api(`${base}/shares/${encodeURIComponent(p.id)}`, { method: 'PATCH', token, body: { role: next } }));
  const setLink = (next) => run(() => api(`${base}/link`, { method: 'PUT', token, body: { role: next } }));
  const copyLink = () => {
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => setMessage('링크를 복사했어요.'),
      () => setError('링크를 복사하지 못했어요.'),
    );
  };

  return (
    <Dialog title="공유" onClose={onClose} wide className="gshare-dialog">
      <p className="gshare-file">{file.name.replace(/\.(gdoc|gsheet|gslides)$/i, '')}</p>

      {/* ① 사람 추가 */}
      {picked ? (
        <div className="gshare-picked">
          <span className="gshare-chip">
            <span className="gshare-avatar sm">{picked.nickname[0]}</span>
            {picked.nickname}
            <button type="button" aria-label="다시 고르기" onClick={() => setPicked(null)}>
              <Glyph name="close" size={16} />
            </button>
          </span>
          <RoleSelect value={picked.isAdmin ? 'writer' : role} disabled={picked.isAdmin || busy} onChange={setRole} />
          <label className="gshare-notify">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> 알림 메일
          </label>
          <button type="button" className="gshare-primary" disabled={busy} onClick={add}>
            추가
          </button>
        </div>
      ) : (
        <div className="gshare-search">
          <Glyph name="search" size={20} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setListOpen(true);
            }}
            onFocus={() => setListOpen(true)}
            onBlur={() => setTimeout(() => setListOpen(false), 150)}
            placeholder="이름으로 사람 추가"
            aria-label="이름으로 사람 추가"
          />
          {listOpen && data && (
            <ul className="gshare-results" role="listbox">
              {candidates.length === 0 && <li className="gshare-empty">추가할 사람이 없어요</li>}
              {candidates.map((m) => (
                <li key={m.userId}>
                  <button type="button" role="option" aria-selected="false" disabled={!m.email} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)}>
                    <span className="gshare-avatar">{m.nickname[0]}</span>
                    <span className="gshare-who">
                      <strong>{m.nickname}</strong>
                      <small>{[m.department, m.email ?? '구글 메일 없음'].filter(Boolean).join(' · ')}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* ② 액세스 권한이 있는 사용자 */}
      <h3 className="gshare-h">액세스 권한이 있는 사용자</h3>
      {loadError && <p className="form-error">{loadError}</p>}
      {!data && !loadError && <p className="muted gshare-loading">불러오는 중…</p>}
      {data && (
        <ul className="gshare-people">
          {data.people.map((p) => (
            <li key={p.id}>
              <span className="gshare-avatar">{nameOf(p)[0]}</span>
              <span className="gshare-who">
                <strong>
                  {nameOf(p)}
                  {p.isAdmin && <em> · 관리자</em>}
                </strong>
                {p.email && nameOf(p) !== p.email && <small>{p.email}</small>}
              </span>
              {p.isOwner ? (
                <span className="gshare-fixed">소유자</span>
              ) : p.isAdmin ? (
                <span className="gshare-fixed" title="관리자는 언제나 편집자예요">편집자</span>
              ) : (
                <RoleSelect value={p.role} disabled={busy} onChange={(next) => changeRole(p, next)} removable />
              )}
            </li>
          ))}
        </ul>
      )}

      {/* ③ 일반 액세스 */}
      <h3 className="gshare-h">일반 액세스</h3>
      {data && (
        <div className="gshare-link">
          <span className={`gshare-access-icon ${data.link ? 'open' : ''}`}>
            <Glyph name={data.link ? 'globe' : 'lock'} size={20} />
          </span>
          <span className="gshare-who">
            <select
              className="gshare-select strong"
              value={data.link ? 'anyone' : 'restricted'}
              disabled={busy}
              onChange={(e) => setLink(e.target.value === 'anyone' ? 'reader' : null)}
              aria-label="일반 액세스"
            >
              <option value="restricted">제한됨</option>
              <option value="anyone">링크가 있는 모든 사용자</option>
            </select>
            <small>{data.link ? '링크가 있는 인터넷상의 모든 사용자가 열 수 있어요' : '액세스 권한이 있는 사용자만 열 수 있어요'}</small>
          </span>
          {data.link && <RoleSelect value={data.link.role} disabled={busy} onChange={setLink} />}
        </div>
      )}

      {(message || error) && (
        <p className={`gshare-msg ${error ? 'error' : ''}`} role="status">
          {error || message}
        </p>
      )}

      <div className="gshare-footer">
        <button type="button" className="gshare-copy" onClick={copyLink} disabled={!url}>
          <Glyph name="link" size={18} />
          링크 복사
        </button>
        <button type="button" className="gshare-primary" onClick={onClose}>
          완료
        </button>
      </div>
    </Dialog>
  );
}

const nameOf = (p) => p.teamtalkName ?? p.name ?? p.email ?? '알 수 없음';

// 글자처럼 보이는 권한 고르기 (removable: 맨 아래 "액세스 권한 삭제")
function RoleSelect({ value, onChange, disabled, removable = false }) {
  return (
    <select className="gshare-select" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label="권한">
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABEL[r]}
        </option>
      ))}
      {removable && (
        <>
          <option disabled>──────────</option>
          <option value={REMOVE}>액세스 권한 삭제</option>
        </>
      )}
    </select>
  );
}
