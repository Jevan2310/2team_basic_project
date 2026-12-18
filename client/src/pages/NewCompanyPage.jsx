import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { FieldError, FormError } from '../components/auth/AuthFields.jsx';
import { COMPANY_SLUG_RULE, lookupCompany } from '../lib/company.js';
import SignupPage from './SignupPage.jsx';

// 새 회사 만들기 (멀티 테넌시, 2026-12-18) — 누구나. 슬랙의 "워크스페이스 만들기" 같은 것
//   1단계: 회사 이름 · 회사 코드 (직원이 로그인할 때 넣는 코드, 겹치면 안 됨)
//   2단계: 그 회사의 최종 관리자 계정 = 회원가입 칸 그대로 (SignupPage newCompany)
// 만들면 그 회사로 바뀌고 바로 로그인. 회사 기본 구성(부서 6개 · 공지방 · 공유 폴더 · 봇 · 회의실)은 서버가 넣어 줌
// 서버: POST /api/platform/companies (worker/src/index.js)
function companyErrors({ name, slug }) {
  const e = {};
  if (name.trim().length < 2 || name.trim().length > 30) e.name = '회사 이름은 2~30자로 적어 주세요.';
  if (!COMPANY_SLUG_RULE.test(slug.trim())) e.slug = '영문 소문자로 시작하는 3~20자(소문자 · 숫자 · -)로 정해 주세요.';
  return e;
}

export default function NewCompanyPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ name: '', slug: '' });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null); // 1단계를 마친 { name, slug }

  if (user) return <Navigate to="/" replace />;
  if (ready) return <SignupPage newCompany={ready} onBack={() => setReady(null)} />;

  const errors = companyErrors(form);
  const shown = (k) => (submitted ? errors[k] : undefined);
  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.name === 'slug' ? e.target.value.toLowerCase() : e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    const next = { name: form.name.trim(), slug: form.slug.trim() };
    try {
      // 이미 있는 코드인지 미리 확인 (최종 확인은 만들 때 서버가 다시 함)
      await lookupCompany(next.slug);
      setError('이미 쓰는 회사 코드예요. 다른 코드를 정해 주세요.');
    } catch {
      setReady(next); // 없는 코드 → 다음 단계
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page auth-page">
      <h1 className="auth-brand" aria-label="TAVO 새 회사 만들기">
        <Logo size={44} className="auth-logo" />
      </h1>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p className="company-step-lead">
          <strong>새 회사</strong>를 만들어요. 회사마다 직원 · 대화 · 파일이 따로 보관돼요.
        </p>
        <label>
          회사 이름
          <input name="name" value={form.name} onChange={onChange} maxLength={30} autoFocus aria-invalid={shown('name') ? true : undefined} />
          <FieldError id="err-company-name">{shown('name')}</FieldError>
        </label>
        <label>
          회사 코드 <small>직원이 로그인할 때 넣는 코드 · 영문 소문자 · 숫자 · -</small>
          <input name="slug" value={form.slug} onChange={onChange} maxLength={20} autoCapitalize="none" spellCheck={false} aria-invalid={shown('slug') ? true : undefined} />
          <FieldError id="err-company-slug">{shown('slug')}</FieldError>
        </label>
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={busy}>{busy ? '확인 중…' : '다음: 최종 관리자 계정'}</button>
      </form>
      <p className="auth-switch">
        이미 회사가 있나요? <Link to="/login" className="auth-switch-link">로그인</Link>
      </p>
    </main>
  );
}
