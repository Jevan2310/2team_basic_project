import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';
import { isOwner, roleLabel, ROLE_LABEL } from '../../lib/roles.js';
import Avatar from '../../components/users/Avatar.jsx';
import Dialog from '../../components/common/Dialog.jsx';

// 관리자 페이지 '조직' 탭 (/admin/org, 2026-12-11)
//   위: 부서 — 추가 · 이름 바꾸기 · 순서(▲▼) · 지우기(사람이 없는 부서만)
//   아래: 사람 — 부서 · 직책 · 권한을 줄에서 바로 바꿈 (권한은 최종 관리자만, 마지막 최종 관리자는 서버가 막음)
//   조직도(/w/org)는 모두가 보는 보기 전용, 바꾸기는 여기 한 곳에서
// 서버: /api/admin/departments … · PUT /api/admin/users/:id/department · position · role
const POSITIONS = ['사원', '팀장'];
const ROLE_ORDER = ['user', 'admin', 'owner'];

export default function OrgPanel() {
  const { token, user } = useAuth();
  const [depts, setDepts] = useState(null); // [{ id, name, sortOrder, people }]
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState(null); // { text, bad } 잠깐 보이는 결과 안내
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(null); // 이름 바꿀 부서
  const [removing, setRemoving] = useState(null); // 지울 부서 (확인 창)
  const [keyword, setKeyword] = useState('');
  const [busy, setBusy] = useState(null); // 바꾸는 중인 사람 id
  const owner = isOwner(user);

  const load = useCallback(() => {
    Promise.all([api('/admin/departments', { token }), api('/admin/users', { token })])
      .then(([d, u]) => {
        setDepts(d.departments);
        setPeople(u.users);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [token]);
  useEffect(() => {
    load();
    // 다른 관리자가 바꿔도 바로 반영
    socket.on('departments:changed', load);
    socket.on('user:updated', load);
    return () => {
      socket.off('departments:changed', load);
      socket.off('user:updated', load);
    };
  }, [load]);
  useEffect(() => {
    if (!note) return undefined;
    const id = setTimeout(() => setNote(null), 2600);
    return () => clearTimeout(id);
  }, [note]);

  const run = async (fn, okText) => {
    try {
      await fn();
      setNote({ text: okText });
      load();
      return true;
    } catch (e) {
      setNote({ text: e.message, bad: true });
      return false;
    }
  };

  // ── 부서 ──
  const addDept = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (await run(() => api('/admin/departments', { method: 'POST', token, body: { name } }), `${name}을(를) 만들었어요.`)) setNewName('');
  };
  const moveDept = (i, step) => {
    const ids = depts.map((d) => d.id);
    const j = i + step;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setDepts((prev) => ids.map((id) => prev.find((d) => d.id === id))); // 바로 보이게, 서버 결과로 다시 맞춤
    run(() => api('/admin/departments/order', { method: 'PUT', token, body: { ids } }), '순서를 바꿨어요.');
  };

  // ── 사람 ──
  const change = (p, what, value) => {
    setBusy(p.id);
    const path = { department: 'department', position: 'position', role: 'role' }[what];
    run(() => api(`/admin/users/${p.id}/${path}`, { method: 'PUT', token, body: { [what]: value } }), `${p.nickname}님의 ${{ department: '부서', position: '직책', role: '권한' }[what]}을 바꿨어요.`).finally(() => setBusy(null));
  };

  const word = keyword.trim().toLowerCase();
  const shown = (people ?? []).filter((p) => !word || [p.nickname, p.username, p.department, p.position, roleLabel(p.role)].filter(Boolean).join(' ').toLowerCase().includes(word));
  const deptOrder = new Map((depts ?? []).map((d, i) => [d.name, i]));
  const sorted = [...shown].sort((a, b) => (deptOrder.get(a.department) ?? 999) - (deptOrder.get(b.department) ?? 999) || a.nickname.localeCompare(b.nickname));

  return (
    <>
      {error && <p className="form-error" role="alert">{error}</p>}
      {note && (
        <p className={`adm-note ${note.bad ? 'bad' : ''}`} role="status">
          {note.text}
        </p>
      )}

      <section className="adm-card" aria-labelledby="adm-depts">
        <header className="adm-card-head">
          <h2 id="adm-depts">부서</h2>
          <span className="muted">{depts ? `${depts.length}개` : ''}</span>
          <form className="adm-add" onSubmit={addDept}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={30} placeholder="새 부서 이름" aria-label="새 부서 이름" />
            <button type="submit" className="adm-btn primary" disabled={!newName.trim()}>
              ＋ 부서 추가
            </button>
          </form>
        </header>
        {!depts && !error && <p className="muted adm-pad">불러오는 중…</p>}
        <ul className="adm-depts">
          {depts?.map((d, i) => (
            <li key={d.id}>
              <span className="adm-dept-name">{d.name}</span>
              <span className="adm-dept-count">{d.people}명</span>
              <span className="adm-dept-actions">
                <button type="button" className="adm-icon" onClick={() => moveDept(i, -1)} disabled={i === 0} aria-label={`${d.name} 위로`} title="위로">
                  ▲
                </button>
                <button type="button" className="adm-icon" onClick={() => moveDept(i, 1)} disabled={i === depts.length - 1} aria-label={`${d.name} 아래로`} title="아래로">
                  ▼
                </button>
                <button type="button" className="adm-btn" onClick={() => setRenaming(d)}>
                  이름 바꾸기
                </button>
                <button
                  type="button"
                  className="adm-btn danger"
                  onClick={() => setRemoving(d)}
                  disabled={d.people > 0}
                  title={d.people > 0 ? '사람이 있는 부서는 지울 수 없어요. 먼저 다른 부서로 옮겨 주세요.' : undefined}
                >
                  지우기
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="adm-card" aria-labelledby="adm-people">
        <header className="adm-card-head">
          <h2 id="adm-people">사람</h2>
          <span className="muted">{people ? `${people.length}명` : ''}</span>
          <input className="adm-search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="이름 · 아이디 · 부서 · 직책 · 권한" aria-label="사람 찾기" />
        </header>
        <p className="muted adm-hint">
          부서 · 직책 · 권한을 고르면 바로 바뀌어요. 권한(관리자 지정 · 해제)은 최종 관리자만 바꿀 수 있어요.
        </p>
        {!people && !error && <p className="muted adm-pad">불러오는 중…</p>}
        {people && sorted.length === 0 && <p className="muted adm-pad">찾는 사람이 없어요.</p>}
        {sorted.length > 0 && (
          <div className="adm-table" role="table" aria-label="사람 목록">
            <div className="adm-tr adm-th" role="row">
              <span role="columnheader">이름</span>
              <span role="columnheader">부서</span>
              <span role="columnheader">직책</span>
              <span role="columnheader">권한</span>
            </div>
            {sorted.map((p) => (
              <div key={p.id} className={`adm-tr ${busy === p.id ? 'busy' : ''}`} role="row">
                <span className="adm-person" role="cell">
                  <Avatar user={p} size={30} />
                  <span className="adm-person-text">
                    <strong>
                      {p.nickname}
                      {p.id === user.id && <small className="adm-me">나</small>}
                    </strong>
                    <small className="muted">@{p.username}</small>
                  </span>
                </span>
                <span role="cell">
                  <select value={p.department ?? ''} onChange={(e) => change(p, 'department', e.target.value || null)} disabled={busy === p.id} aria-label={`${p.nickname} 부서`}>
                    <option value="">부서 없음</option>
                    {depts?.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </span>
                <span role="cell">
                  <select value={p.position ?? '사원'} onChange={(e) => change(p, 'position', e.target.value)} disabled={busy === p.id} aria-label={`${p.nickname} 직책`}>
                    {POSITIONS.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </span>
                <span role="cell">
                  {owner ? (
                    <select value={p.role} onChange={(e) => change(p, 'role', e.target.value)} disabled={busy === p.id} aria-label={`${p.nickname} 권한`} className={`adm-role ${p.role}`}>
                      {ROLE_ORDER.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={`adm-role-tag ${p.role}`}>{roleLabel(p.role)}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {renaming && <RenameDialog dept={renaming} onClose={() => setRenaming(null)} onSave={(name) => run(() => api(`/admin/departments/${renaming.id}`, { method: 'PUT', token, body: { name } }), `부서 이름을 ${name}(으)로 바꿨어요.`)} />}
      {removing && (
        <Dialog title="부서 지우기" className="admin-dialog" onClose={() => setRemoving(null)}>
          <p>
            <strong>{removing.name}</strong>을(를) 지울까요?
            <br />
            <small className="muted">그 부서 공지 · 결재 규칙 · 드라이브 부서 권한 · 일정 공유도 같이 지워져요. 되돌릴 수 없어요.</small>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setRemoving(null)}>
              취소
            </button>
            <button
              type="button"
              className="danger-fill"
              onClick={() => {
                const d = removing;
                setRemoving(null);
                run(() => api(`/admin/departments/${d.id}`, { method: 'DELETE', token }), `${d.name}을(를) 지웠어요.`);
              }}
            >
              지우기
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// 부서 이름 바꾸기 창: 바꾸면 그 부서 사람 · 부서방 · 권한이 모두 새 이름으로 (서버 CASCADE)
function RenameDialog({ dept, onClose, onSave }) {
  const [name, setName] = useState(dept.name);
  const [busy, setBusy] = useState(false);
  const same = name.trim() === dept.name;
  const submit = async (e) => {
    e.preventDefault();
    if (same || !name.trim()) return;
    setBusy(true);
    if (await onSave(name.trim())) onClose();
    else setBusy(false);
  };
  return (
    <Dialog title="부서 이름 바꾸기" className="admin-dialog" onClose={() => !busy && onClose()}>
      <form onSubmit={submit}>
        <label className="tt-org-move-field">
          새 이름
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoFocus />
        </label>
        <p className="muted adm-hint">{dept.people}명의 부서 · 부서방 이름 · 드라이브 권한이 모두 새 이름으로 바뀌어요.</p>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={busy}>
            취소
          </button>
          <button type="submit" className="primary" disabled={busy || same || !name.trim()}>
            {busy ? '바꾸는 중…' : '바꾸기'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
