import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { FloatField, FormError, PasswordInput } from '../components/auth/AuthFields.jsx';
import { usePopover } from '../components/common/usePopover.js';
import { CompanyStep, CompanyField } from '../components/auth/CompanyStep.jsx';
import { useCompany, clearCompany, setCompany } from '../lib/company.js';

// "로그인 유지" 옆의 흐린 ? (2026-12-17): 누르면 얼마나 유지되는지 설명 (마우스를 올려야 뜨던 title 대신 — 휴대폰에서도 보이게)
// <label> 밖에 둔다: 안에 두면 ? 를 눌러도 체크가 같이 바뀜. 바깥을 누르거나 Esc 면 닫힘 (usePopover)
function KeepLoginHelp() {
  const p = usePopover({ width: 260, height: 120 });
  return (
    <>
      <button ref={p.btn} type="button" className={`auth-help ${p.open ? 'open' : ''}`} onClick={p.toggle} aria-label="로그인 유지 설명" aria-expanded={p.open}>
        ?
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="auth-help-pop" role="tooltip" style={{ ...p.style, maxHeight: undefined }}>
            브라우저를 닫아도 로그인이 유지돼요.
            <br />
            <b>7일 동안 쓰지 않으면</b> 로그아웃되고, 계속 써도 <b>30일이 지나면</b> 다시 로그인해야 해요.
          </div>,
          document.body,
        )}
    </>
  );
}

export default function LoginPage() {
  const { user, login, logoutNotice } = useAuth();
  const company = useCompany(); // 멀티 테넌시 (2026-12-18): 회사 코드를 먼저 → 그다음 아이디 · 비밀번호
  const [prevCompany, setPrevCompany] = useState(null); // [바꾸기]를 누르기 전 회사 → "돌아가기"
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '' });
  // 로그인 유지 (2026-12-17): 기본은 꺼짐. 켜면 브라우저를 닫아도 유지 (7일 안 쓰면 · 30일이 지나면 로그아웃, AuthContext)
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // 로그인하면 로그아웃 전에 보던 화면과 상관없이 항상 홈으로 (2026-12-16)
  const goTo = '/';
  if (user) return <Navigate to={goTo} replace />;

  const brand = (
    <h1 className="auth-brand" aria-label="TAVO 로그인">
      <Logo size={44} className="auth-logo" />
    </h1>
  );
  if (!company) {
    return (
      <main className="page auth-page">
        {brand}
        {logoutNotice && (
          <p className="auth-notice" role="status">
            {logoutNotice}
          </p>
        )}
        <CompanyStep back={prevCompany} onCancel={() => setCompany(prevCompany)} />
      </main>
    );
  }

  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    // 빈 칸이면 브라우저 기본 말풍선 대신 우리 안내로 (회원가입과 같게, form noValidate) — 2026-12-09 점검
    if (!form.username.trim() || !form.password) {
      setError(!form.username.trim() ? '아이디를 넣어 주세요.' : '비밀번호를 넣어 주세요.');
      e.currentTarget.querySelector(!form.username.trim() ? '#login-username' : '#login-password')?.focus();
      return;
    }
    setSubmitting(true);
    try {
      // 임시 비밀번호로 들어온 사람은 RequireAuth 가 비밀번호 바꾸기 화면(/password)으로 보낸다
      await login(form.username.trim(), form.password, remember);
      navigate(goTo, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page auth-page">
      {/* 로그인 화면은 "로그인" 글자 없이 TAVO 로고(아이콘 + 이름)만 (2026-12-07). 화면 읽기 프로그램에는 "TAVO 로그인" */}
      {brand}
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {/* 로그아웃된 이유 안내 (7일 동안 안 씀 · 기간 끝 · 다른 곳에서 로그인 · 관리자, AuthContext). 다시 로그인하면 사라짐 */}
        {logoutNotice && (
          <p className="auth-notice" role="status">
            {logoutNotice}
          </p>
        )}
        {/* "아이디"·"비밀번호"는 칸 안에 있다가 누르거나 글자를 넣으면 테두리 위로 올라감 (FloatField, 2026-12-09).
            처음 화면에서 "아이디"가 칸 안에 보이도록 자동 커서(autoFocus)는 뺐다 — 있으면 들어오자마자 이름표가 올라가 버림 */}
        <CompanyField
          company={company}
          onChange={() => {
            setPrevCompany(company);
            clearCompany();
          }}
        />
        <FloatField id="login-username" label="아이디" filled={Boolean(form.username)}>
          <input id="login-username" name="username" value={form.username} onChange={onChange} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </FloatField>
        <FloatField id="login-password" label="비밀번호" filled={Boolean(form.password)}>
          <PasswordInput id="login-password" name="password" value={form.password} onChange={onChange} autoComplete="current-password" required />
        </FloatField>
        <div className="auth-keep-row">
          <label className="auth-keep">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>로그인 유지</span>
          </label>
          <KeepLoginHelp />
          <small>공용 PC에서는 체크하지 마세요</small>
        </div>
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? '로그인 중…' : '로그인'}</button>
        {/* 아이디·비밀번호 찾기 (2026-12-09). 메일 발송이 없어서 비밀번호는 관리자가 임시 비밀번호를 만들어 준다 */}
        <p className="auth-find">
          <Link to="/find?tab=id">아이디 찾기</Link>
          <span className="auth-find-sep" aria-hidden="true">|</span>
          <Link to="/find?tab=password">비밀번호 찾기</Link>
        </p>
      </form>
      <p className="auth-switch">
        계정이 없으신가요? <Link to="/signup" className="auth-switch-link">회원가입</Link>
      </p>
    </main>
  );
}
