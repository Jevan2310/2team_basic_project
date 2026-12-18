import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FloatField, FormError } from './AuthFields.jsx';
import { lookupCompany, searchCompanies, setCompany } from '../../lib/company.js';
import Icon from '../common/Icon.jsx';

// 회사 고르기 (멀티 테넌시, 2026-12-18) — 로그인 화면에서 회사가 아직 없을 때
// 회사 이름이나 코드를 몇 글자 치면 아래에 비슷한 회사가 나오고(최대 5개) 눌러서 고른다. 코드를 정확히 치고 [다음]을 눌러도 됨
// 고르면 이 브라우저가 기억하고(lib/company.js) 바로 로그인 칸으로 바뀐다
// 코드를 모르면: 최종 관리자는 회사 코드 찾기(메일), 직원은 최종 관리자에게 물어봄
// onCancel: 로그인 화면에서 [바꾸기]로 들어왔을 때 "원래 회사로" (back = 원래 회사)
export function CompanyStep({ back = null, onCancel }) {
  const [text, setText] = useState('');
  const [list, setList] = useState([]);
  const [active, setActive] = useState(-1); // 화살표로 고른 줄
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef(0); // 늦게 온 예전 검색 결과가 새 결과를 덮지 않게

  // 칠 때마다 잠깐(0.2초) 기다렸다가 찾기
  useEffect(() => {
    const word = text.trim();
    const n = ++asked.current;
    const timer = setTimeout(
      () => {
        if (!word) {
          setList([]);
          return;
        }
        searchCompanies(word)
          .then((found) => {
            if (n !== asked.current) return;
            setList(found);
            setActive(-1);
          })
          .catch(() => n === asked.current && setList([]));
      },
      word ? 200 : 0,
    );
    return () => clearTimeout(timer);
  }, [text]);

  const choose = (company) => {
    setError('');
    setCompany(company);
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (active >= 0 && list[active]) return choose(list[active]);
    if (!text.trim()) return setError('회사 이름이나 회사 코드를 넣어 주세요.');
    const exact = list.find((c) => c.slug === text.trim().toLowerCase());
    if (exact) return choose(exact);
    setBusy(true);
    try {
      choose(await lookupCompany(text));
    } catch {
      setError(list.length ? '아래 목록에서 회사를 골라 주세요.' : '찾는 회사가 없어요. 회사 이름이나 코드를 다시 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e) => {
    if (!list.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % list.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? list.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setList([]);
    }
  };

  return (
    <>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p className="company-step-lead">
          들어갈 <strong>회사</strong>를 찾아 주세요. 회사 이름이나 회사 코드를 몇 글자만 쳐도 돼요.
        </p>
        <div className="company-search">
          <FloatField id="company-search" label="회사 이름 또는 회사 코드" filled={Boolean(text)}>
            <input
              id="company-search"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setActive(-1); // 새로 치면 예전 목록에서 고른 줄은 풀기 (Enter 가 엉뚱한 회사를 고르지 않게)
              }}
              onKeyDown={onKeyDown}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              role="combobox"
              aria-expanded={list.length > 0}
              aria-controls="company-options"
              aria-activedescendant={active >= 0 ? `company-option-${active}` : undefined}
            />
          </FloatField>
          {list.length > 0 && (
            <ul id="company-options" className="company-options" role="listbox" aria-label="찾은 회사">
              {list.map((c, i) => (
                <li key={c.slug} id={`company-option-${i}`} role="option" aria-selected={i === active}>
                  <button type="button" className={i === active ? 'active' : ''} onClick={() => choose(c)} onMouseEnter={() => setActive(i)}>
                    <Icon name="building" size={14} />
                    <strong>{c.name}</strong>
                    <span className="muted">{c.slug}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={busy}>{busy ? '확인 중…' : '다음'}</button>
        <p className="auth-find">
          <Link to="/find-company">회사 코드를 모르겠어요</Link>
          {back && (
            <>
              <span className="auth-find-sep" aria-hidden="true">|</span>
              <a href="#back" onClick={(e) => (e.preventDefault(), onCancel())}>
                {back.name}(으)로 돌아가기
              </a>
            </>
          )}
        </p>
      </form>
      <p className="auth-switch">
        회사를 처음 쓰시나요? <Link to="/new-company" className="auth-switch-link">새 회사 만들기</Link>
      </p>
    </>
  );
}

// 로그인 · 가입 칸의 첫 줄 "회사" (2026-12-18): 지금 회사 + [바꾸기]. 누르면 회사 찾기로 (onChange)
// 로그아웃해도 브라우저가 마지막 회사를 기억해서 바로 로그인 칸이 나오므로, 다른 회사로 갈 수 있는 길을 칸처럼 크게 보여 줌
export function CompanyField({ company, onChange }) {
  return (
    <div className="company-field">
      <span className="company-field-label">회사</span>
      <button type="button" className="company-field-box" onClick={onChange} aria-label={`회사: ${company.name} (${company.slug}). 다른 회사로 바꾸기`}>
        <Icon name="building" size={16} />
        <strong>{company.name}</strong>
        <span className="muted">{company.slug}</span>
        <span className="company-field-change">바꾸기</span>
      </button>
    </div>
  );
}
