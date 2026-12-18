import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { FieldError, FormError } from '../components/auth/AuthFields.jsx';
import { COMPANY_SLUG_RULE, lookupCompany } from '../lib/company.js';
import SignupPage from './SignupPage.jsx';

// 새 회사 만들기 (멀티 테넌시, 2026-12-18) — 누구나. 슬랙의 "워크스페이스 만들기" 같은 것
//   1단계: 회사 이름 · 회사 코드 (직원이 로그인할 때 넣는 코드, 겹치면 안 됨)
//   2단계: 그 회사의 최종 관리자 계정 = 회원가입 칸 그대로 (SignupPage newCompany)
//   3단계: 최종 관리자 회사 메일로 6자리 코드 → 맞으면 회사를 만듦 (회사 코드를 잊었을 때 이 메일로 찾음 — 로그인 화면 › 회사 코드를 모르겠어요)
// 만들면 그 회사로 바뀌고 바로 로그인. 회사 기본 구성(부서 6개 · 공지방 · 공유 폴더 · 봇 · 회의실)은 서버가 넣어 줌
// 서버: POST /api/platform/email-code → POST /api/platform/companies (worker/src/index.js)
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
  const [owner, setOwner] = useState(null); // 2단계를 마친 { owner(보낼 값), form(돌아갈 때 채울 값) }
  const [sentLog, setSentLog] = useState({}); // 메일 주소 → { at, demo, demoCode? } 이미 코드를 보낸 주소 (3단계를 다시 열어도 또 보내지 않게)

  if (user) return <Navigate to="/" replace />;
  // "계정 정보 고치기" → 2단계로, 채운 칸은 그대로
  if (ready && owner?.owner) return <EmailCodeStep company={ready} owner={owner.owner} sentLog={sentLog} onSent={(email, record) => setSentLog((log) => ({ ...log, [email]: record }))} onBack={() => setOwner((o) => ({ form: o.form, owner: null }))} />;
  if (ready)
    return (
      <SignupPage
        newCompany={ready}
        onBack={(form) => {
          setOwner({ form, owner: null }); // 채우던 칸은 기억해 두었다가 다시 2단계로 오면 그대로
          setReady(null);
        }}
        initialForm={owner?.form ?? null}
        onOwnerReady={(o, form) => setOwner({ owner: o, form })}
      />
    );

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

// 3단계: 회사 메일 인증 코드 → 회사 만들기
function EmailCodeStep({ company, owner, sentLog, onSent, onBack }) {
  const { createCompany } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const email = String(owner.workEmail ?? '').trim().toLowerCase();
  const before = sentLog[email]; // 이 주소로 이미 보낸 적 → 또 보내지 않고 그 코드를 씀
  const [sent, setSent] = useState(before ?? null); // { at, demo, demoCode? }
  const [wait, setWait] = useState(() => (before ? Math.max(0, 60 - Math.floor((Date.now() - before.at) / 1000)) : 0)); // 다시 보내기까지 남은 초
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setError('');
    try {
      const r = await api('/platform/email-code', { method: 'POST', body: { email: owner.workEmail } });
      const record = { ...r, at: Date.now() };
      onSent(email, record);
      setSent(record);
      setWait(60);
    } catch (err) {
      if (err.status === 429 && sent) {
        setError('조금 전에 보낸 코드를 그대로 넣으면 돼요.');
      } else setError(err.message);
      if (err.status === 429) setWait(err.wait ?? 60);
    }
  };

  // 이 단계에 처음 들어오면 한 번 보냄 (이미 보낸 주소면 안 보냄). 잠깐 미뤘다가 보내고 정리 때 취소 → StrictMode 의 두 번 실행에도 한 번만
  useEffect(() => {
    if (before) return undefined;
    const t = setTimeout(send, 0);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!wait) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(code.trim())) return setError('메일로 받은 6자리 숫자를 넣어 주세요.');
    setBusy(true);
    try {
      await createCompany(company, owner, code.trim());
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page auth-page">
      <h1 className="auth-brand" aria-label="TAVO 새 회사 만들기">
        <Logo size={44} className="auth-logo" />
      </h1>
      <p className="company-line">
        <strong>{company.name}</strong>
        <span className="muted">{company.slug}</span>
      </p>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p className="company-step-lead">
          최종 관리자 회사 메일 <strong>{owner.workEmail}</strong> 로 6자리 인증 코드를 보냈어요. 10분 안에 넣어 주세요.
        </p>
        {sent?.demo && (
          <p className="auth-notice">
            <small>시연 모드 (메일 설정 없음) — 코드: <strong>{sent.demoCode}</strong></small>
          </p>
        )}
        <div className="email-code-row">
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="인증 코드" autoFocus />
        </div>
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={busy}>{busy ? '만드는 중…' : '회사 만들기'}</button>
        <p className="auth-find">
          <a href="#resend" onClick={(e) => (e.preventDefault(), wait ? null : send())} aria-disabled={wait > 0}>
            {wait ? `다시 보내기 (${wait}초)` : '코드 다시 보내기'}
          </a>
          <span className="auth-find-sep" aria-hidden="true">|</span>
          <a href="#back" onClick={(e) => (e.preventDefault(), onBack())}>
            계정 정보 고치기
          </a>
        </p>
      </form>
    </main>
  );
}
