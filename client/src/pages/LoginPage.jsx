import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { FloatField, FormError, PasswordInput } from '../components/auth/AuthFields.jsx';
import { CompanyStep, CompanyField } from '../components/auth/CompanyStep.jsx';
import { useCompany, clearCompany, setCompany } from '../lib/company.js';
import AuthHelp from '../components/auth/AuthHelp.jsx';
import TwoFactorStep from '../components/auth/TwoFactorStep.jsx';

export default function LoginPage() {
  const { user, login, logoutNotice } = useAuth();
  const company = useCompany(); // 멀티 테넌시 (2026-12-18): 회사 코드를 먼저 → 그다음 아이디 · 비밀번호
  const [prevCompany, setPrevCompany] = useState(null); // [바꾸기]를 누르기 전 회사 → "돌아가기"
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '' });
  // 로그인 유지 (2026-12-17): 기본은 꺼짐. 켜면 브라우저를 닫아도 유지 (7일 안 쓰면 · 30일이 지나면 로그아웃, AuthContext)
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  // 가입 승인 대기 (2026-12-18 포너): 틀린 게 아니라 기다리는 중이라 빨간 오류 대신 안내 상자로 (서버 403 SIGNUP_PENDING)
  const [pending, setPending] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // 2차 인증 단계 (2026-12-18): 비밀번호가 맞았는데 본인 확인 수단을 등록한 사람이면 서버가 준 { ticket, methods, … } → TwoFactorStep
  const [challenge, setChallenge] = useState(null);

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
    setPending('');
    // 빈 칸이면 브라우저 기본 말풍선 대신 우리 안내로 (회원가입과 같게, form noValidate) — 2026-12-09 점검
    if (!form.username.trim() || !form.password) {
      setError(!form.username.trim() ? '아이디를 넣어 주세요.' : '비밀번호를 넣어 주세요.');
      e.currentTarget.querySelector(!form.username.trim() ? '#login-username' : '#login-password')?.focus();
      return;
    }
    setSubmitting(true);
    try {
      // 임시 비밀번호로 들어온 사람은 RequireAuth 가 비밀번호 바꾸기 화면(/password)으로 보낸다
      const needs2fa = await login(form.username.trim(), form.password, remember);
      if (needs2fa) {
        setChallenge(needs2fa); // 2차 인증 단계로 (통과하면 user 가 생겨서 위의 Navigate 가 홈으로)
        setForm((prev) => ({ ...prev, password: '' })); // 비밀번호는 더 쓸 일이 없으니 화면에서 지움
        return;
      }
      navigate(goTo, { replace: true });
    } catch (err) {
      if (err.code === 'SIGNUP_PENDING') setPending(err.message);
      else setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page auth-page">
      {/* 로그인 화면은 "로그인" 글자 없이 TAVO 로고(아이콘 + 이름)만 (2026-12-07). 화면 읽기 프로그램에는 "TAVO 로그인" */}
      {brand}
      {challenge ? (
        // 2차 인증: "다른 계정으로 로그인" · 5분이 지나면 처음(아이디 · 비밀번호)으로. message 가 있으면 로그인 칸 아래에 안내
        <TwoFactorStep
          challenge={challenge}
          onCancel={(message) => {
            setChallenge(null);
            setError(message);
          }}
        />
      ) : (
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
            {/* "로그인 유지" 옆의 흐린 ? (2026-12-17): 누르면 얼마나 유지되는지 설명 (AuthHelp — 2차 인증의 "브라우저 기억하기"와 같이 씀) */}
            <AuthHelp label="로그인 유지 설명">
              브라우저를 닫아도 로그인이 유지돼요.
              <br />
              <b>7일 동안 쓰지 않으면</b> 로그아웃되고,
              <br />
              계속 써도 <b>30일이 지나면</b> 다시 로그인해야 해요.
            </AuthHelp>
            <small>공용 PC에서는 체크하지 마세요</small>
          </div>
          {pending && (
            <p className="auth-notice" role="status">
              {pending}
            </p>
          )}
          <FormError>{error}</FormError>
          <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? '로그인 중…' : '로그인'}</button>
          {/* 아이디·비밀번호 찾기 (2026-12-09). 메일 발송이 없어서 비밀번호는 관리자가 임시 비밀번호를 만들어 준다 */}
          <p className="auth-find">
            <Link to="/find?tab=id">아이디 찾기</Link>
            <span className="auth-find-sep" aria-hidden="true">|</span>
            <Link to="/find?tab=password">비밀번호 찾기</Link>
          </p>
        </form>
      )}
      {/* 2차 인증 중에는 회원가입 안내를 숨김 (이미 계정이 있는 사람) */}
      {!challenge && (
        <p className="auth-switch">
          계정이 없으신가요? <Link to="/signup" className="auth-switch-link">회원가입</Link>
        </p>
      )}
    </main>
  );
}
