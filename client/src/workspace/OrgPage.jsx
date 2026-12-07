import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import Avatar from '../components/users/Avatar.jsx';
import { PageHead } from './FeaturePages.jsx';

// 조직도 (/w/org, 2026-12-07 점검에서 추가): 부서별 사람 목록. 실제 가입한 사람(/api/users)으로 그린다
// 사람을 누르면 1:1 대화로. 서버·DB 는 바꾸지 않았다 (있는 API 만 씀)
export default function OrgPage({ roomsApi, toast }) {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const [people, setPeople] = useState(null);
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');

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
  // 부서별로 묶기 (서버가 부서 → 이름 순으로 준다). 내 부서를 맨 앞에
  const groups = [];
  for (const p of found) {
    const name = p.department ?? '부서 없음';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, people: [] }));
    g.people.push(p);
  }
  groups.sort((a, b) => (b.name === user.department) - (a.name === user.department));

  const talk = async (person) => {
    if (person.id === user.id) return navigate('/profile');
    try {
      const room = await roomsApi.openDirect(person.id);
      navigate(`/rooms/${room.id}`);
    } catch (e) {
      toast(e.message);
    }
  };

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
                  <button type="button" className="tt-org-person" onClick={() => talk(p)} title={p.id === user.id ? '내 프로필' : `${p.nickname} 님과 1:1 대화`}>
                    <Avatar user={p} size={36} />
                    <span className="tt-org-name">
                      <strong>{p.nickname}</strong>
                      {p.id === user.id && <small>나</small>}
                      {p.role === 'admin' && <small>관리자</small>}
                    </span>
                    <span className="tt-org-go">{p.id === user.id ? '프로필' : '대화'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
