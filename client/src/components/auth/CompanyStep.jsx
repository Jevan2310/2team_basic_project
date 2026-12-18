import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FloatField, FormError } from './AuthFields.jsx';
import { clearCompany, lookupCompany, setCompany } from '../../lib/company.js';
import Icon from '../common/Icon.jsx';

// 회사 코드 입력 (멀티 테넌시, 2026-12-18) — 로그인 화면에서 회사가 아직 없을 때. 슬랙의 "워크스페이스 주소" 같은 것
// 맞는 코드면 이 브라우저가 기억하고(lib/company.js) 바로 로그인 칸으로 바뀐다
export function CompanyStep() {
  const [slug, setSlug] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!slug.trim()) return setError('회사 코드를 넣어 주세요.');
    setBusy(true);
    try {
      setCompany(await lookupCompany(slug));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p className="company-step-lead">회사에서 받은 <strong>회사 코드</strong>를 넣어 주세요.</p>
        <FloatField id="company-slug" label="회사 코드" filled={Boolean(slug)}>
          <input id="company-slug" value={slug} onChange={(e) => setSlug(e.target.value)} autoComplete="organization" autoCapitalize="none" spellCheck={false} maxLength={20} />
        </FloatField>
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={busy}>{busy ? '확인 중…' : '다음'}</button>
      </form>
      <p className="auth-switch">
        회사를 처음 쓰시나요? <Link to="/new-company" className="auth-switch-link">새 회사 만들기</Link>
      </p>
    </>
  );
}

// 로그인 · 가입 화면 위의 "지금 회사" 줄 + 회사 바꾸기
export function CompanyLine({ company }) {
  return (
    <p className="company-line">
      <Icon name="building" size={14} />
      <strong>{company.name}</strong>
      <span className="muted">{company.slug}</span>
      <button type="button" className="company-line-change" onClick={clearCompany}>
        회사 바꾸기
      </button>
    </p>
  );
}
