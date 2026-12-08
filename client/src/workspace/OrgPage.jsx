import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import Avatar from '../components/users/Avatar.jsx';
import { useProfileCard } from '../components/users/useProfileCard.js';
import { PageHead } from './FeaturePages.jsx';

// 조직도 (/w/org, 2026-12-07 점검에서 추가): 부서별 사람 목록. 실제 가입한 사람(/api/users)으로 그린다
// 사람을 누르면 (나 포함) 채팅방과 같은 프로필 카드가 그 사람 옆에 뜬다 — 2026-12-08 포너 요청.
// 예전엔 누르자마자 1:1 대화방으로 넘어가서 잘못 누르면 원치 않는 방이 생겼다.
// 이제 대화는 카드의 "1:1 대화" 버튼으로, 내 카드는 "내 프로필 수정" 버튼으로 간다
export default function OrgPage() {
  const { user, token } = useAuth();
  const openProfile = useProfileCard(); // 프로필 카드 열기 (PersonRow·MessageItem 과 같은 함수)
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
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
