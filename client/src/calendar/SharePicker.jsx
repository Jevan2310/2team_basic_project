import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { useDepartments } from '../lib/useDepartments.js';

// 공개 범위 "직원 선택": 이름·부서로 찾아서 고르기 (고른 사람은 위에 칩으로)
export function PeoplePicker({ value, onChange, disabled }) {
  const { token, user } = useAuth();
  const [people, setPeople] = useState([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    api('/users', { token })
      .then((d) => alive && setPeople(d.users.filter((u) => u.id !== user?.id)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token, user?.id]);

  const picked = people.filter((p) => value.includes(p.id));
  const word = q.trim();
  const list = people.filter((p) => !word || p.nickname.includes(word) || (p.department ?? '').includes(word));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div className="tt-share">
      {picked.length > 0 && (
        <div className="tt-share-chips">
          {picked.map((p) => (
            <button key={p.id} type="button" className="tt-chip" onClick={() => toggle(p.id)} disabled={disabled} aria-label={`${p.nickname} 빼기`}>
              {p.nickname} ✕
            </button>
          ))}
        </div>
      )}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·팀으로 찾기" disabled={disabled} aria-label="직원 찾기" />
      <ul className="tt-share-list">
        {list.map((p) => (
          <li key={p.id}>
            <label>
              <input type="checkbox" checked={value.includes(p.id)} onChange={() => toggle(p.id)} disabled={disabled} />
              {p.nickname} <small className="muted">{p.department ?? '부서 없음'}</small>
            </label>
          </li>
        ))}
        {list.length === 0 && <li className="muted">찾는 직원이 없어요</li>}
      </ul>
    </div>
  );
}

// 공개 범위 "팀 선택": 부서 여러 개 고르기
export function TeamPicker({ value, onChange, disabled }) {
  const departments = useDepartments();
  const toggle = (name) => onChange(value.includes(name) ? value.filter((v) => v !== name) : [...value, name]);
  return (
    <div className="tt-share-chips">
      {departments.map((d) => (
        <label key={d.id} className={`tt-chip pick ${value.includes(d.name) ? 'on' : ''}`}>
          <input type="checkbox" checked={value.includes(d.name)} onChange={() => toggle(d.name)} disabled={disabled} />
          {d.name}
        </label>
      ))}
    </div>
  );
}
