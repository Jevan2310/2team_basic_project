import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useDepartments } from '../lib/useDepartments.js';
import Dialog from '../components/common/Dialog.jsx';
import Avatar from '../components/users/Avatar.jsx';
import { useProfileCard } from '../components/users/useProfileCard.js';
import { PageHead } from './FeaturePages.jsx';

// 조직도 (/w/org, 2026-12-07 점검에서 추가): 부서별 사람 목록. 실제 가입한 사람(/api/users)으로 그린다
// 사람을 누르면 (나 포함) 채팅방과 같은 프로필 카드가 그 사람 옆에 뜬다 — 2026-12-08 포너 요청.
// 예전엔 누르자마자 1:1 대화방으로 넘어가서 잘못 누르면 원치 않는 방이 생겼다.
// 이제 대화는 카드의 "1:1 대화" 버튼으로, 내 카드는 "내 프로필 수정" 버튼으로 간다
// 부서 변경 (2026-12-09 포너): 관리자에게만 사람 줄마다 "부서 변경" 버튼 → 부서 고르기 창.
//   서버 PUT /api/admin/users/:id/department. 본인은 내 프로필에서 부서를 못 바꾼다 (보기만)
export default function OrgPage() {
  const { user, token } = useAuth();
  const openProfile = useProfileCard(); // 프로필 카드 열기 (PersonRow·MessageItem 과 같은 함수)
  const [people, setPeople] = useState(null);
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');
  const [moving, setMoving] = useState(null); // 부서 변경 창을 연 사람 (관리자만)
  const isAdmin = user.role === 'admin';

  // 누가 이름·사진·부서를 바꾸면 (관리자가 부서를 바꾼 것 포함) 목록에도 바로 반영 → 다른 부서 묶음으로 옮겨짐
  useEffect(() => {
    const onUpdated = (changed) => setPeople((prev) => prev?.map((p) => (p.id === changed.id ? { ...p, ...changed } : p)) ?? prev);
    socket.on('user:updated', onUpdated);
    return () => socket.off('user:updated', onUpdated);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api('/users', { token })
      .then((d) => !cancelled && setPeople(d.users))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const word = keyword.trim().toLowerCase();
  const found = (people ?? []).filter((p) => `${p.nickname} ${p.department ?? ''}`.toLowerCase().includes(word));
  // 부서별로 묶기. 내 부서를 맨 앞에. 부서가 바뀐 사람이 섞일 수 있어서 부서(없음은 맨 뒤) → 이름 순으로 다시 정렬
  const groups = [];
  const sorted = [...found].sort((a, b) => (a.department == null) - (b.department == null) || (a.department ?? '').localeCompare(b.department ?? '') || a.nickname.localeCompare(b.nickname));
  for (const p of sorted) {
    const name = p.department ?? '부서 없음';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, people: [] }));
    g.people.push(p);
  }
  groups.sort((a, b) => (b.name === user.department) - (a.name === user.department));


  return (
    <div className="tt-page">
      <PageHead title="조직도" sub={people ? `${groups.length}개 부서 · ${found.length}명` : ''} proto={false}>
        <input className="tt-org-search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="이름·부서로 찾기" aria-label="조직도에서 찾기" />
      </PageHead>
      {error && <p className="form-error">{error}</p>}
      {!people && !error && <p className="muted">불러오는 중…</p>}
      {people && found.length === 0 && <p className="muted">찾는 사람이 없어요.</p>}
      <div className="tt-org">
        {groups.map((g) => (
          <section key={g.name} className="tt-card tt-org-dept">
            <h2>
              {g.name} <span className="muted">{g.people.length}명</span>
              {g.name === user.department && <span className="tt-pill ok">내 부서</span>}
            </h2>
            <ul>
              {g.people.map((p) => (
                <li key={p.id}>
                  <button type="button" className="tt-org-person" onClick={(e) => openProfile?.(p, e.currentTarget)} title={`${p.nickname} 프로필 보기`} aria-haspopup="dialog">
                    <Avatar user={p} size={36} />
                    <span className="tt-org-name">
                      <strong>{p.nickname}</strong>
                      {p.id === user.id && <small>나</small>}
                      {p.role === 'admin' && <small>관리자</small>}
                    </span>
                    <span className="tt-org-go">프로필</span>
                  </button>
                  {isAdmin && (
                    <button type="button" className="tt-org-move" onClick={() => setMoving(p)} title={`${p.nickname} 부서 변경`} aria-label={`${p.nickname} 부서 변경`}>
                      부서 변경
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {moving && (
        <MoveDepartmentDialog
          person={moving}
          token={token}
          onClose={() => setMoving(null)}
          onMoved={(changed) => setPeople((prev) => prev.map((p) => (p.id === changed.id ? { ...p, ...changed } : p)))}
        />
      )}
    </div>
  );
}

// 부서 변경 창 (관리자): 지금 부서가 미리 골라져 있고, 같은 부서면 변경 버튼이 꺼져 있음
function MoveDepartmentDialog({ person, token, onClose, onMoved }) {
  const departments = useDepartments();
  const [department, setDepartment] = useState(person.department ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const same = department === (person.department ?? '');

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await api(`/admin/users/${person.id}/department`, { method: 'PUT', token, body: { department: department || null } });
      onMoved(data.user);
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="부서 변경" className="admin-dialog" onClose={() => !busy && onClose()}>
      <p>
        <strong>{person.nickname}</strong>님의 부서를 바꿔요.
        <br />
        <small className="muted">지금: {person.department ?? '부서 없음'} · 바꾸면 부서방도 새 부서로 옮겨져요.</small>
      </p>
      <label className="tt-org-move-field">
        새 부서
        <select value={department} onChange={(e) => setDepartment(e.target.value)} autoFocus>
          <option value="">부서 없음</option>
          {departments.map((d) => (
            <option key={d.id} value={d.name}>{d.name}</option>
          ))}
        </select>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-buttons">
        <button type="button" onClick={onClose} disabled={busy}>취소</button>
        <button type="button" className="primary" onClick={save} disabled={busy || same}>
          {busy ? '바꾸는 중…' : '변경'}
        </button>
      </div>
    </Dialog>
  );
}
