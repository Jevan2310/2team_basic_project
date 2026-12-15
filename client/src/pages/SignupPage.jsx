import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { useDepartments } from '../lib/useDepartments.js';
import ContactFields from '../components/users/ContactFields.jsx';
import { EMPTY_CONTACT, contactErrors, trimContact } from '../lib/contact.js';
import { FieldError, FormError, PasswordInput, PasswordRules, PASSWORD_INPUT_MAX, passwordError, USERNAME_RULE } from '../components/auth/AuthFields.jsx';
import ConsentFields from '../components/auth/ConsentFields.jsx';
import { CONSENT_ITEMS, currentConsentVersions } from '../../../shared/legal.js';

// 칸마다 틀린 곳 안내 (서버 규칙과 같게 — 서버도 다시 검사한다). 맞으면 그 칸은 빠짐
function signupErrors(form) {
  const e = {};
  if (!USERNAME_RULE.test(form.username.trim())) e.username = '영어 소문자·숫자·_ 로 4~20자를 넣어 주세요.';
  // 비밀번호 규칙은 서버와 같은 파일 (shared/passwordPolicy.js) — 어긋난 첫 규칙을 칸 아래에, 규칙 목록에는 전부 표시
  const pwError = passwordError(form.password, { username: form.username.trim() });
  if (pwError) e.password = pwError;
  if (!form.passwordCheck) e.passwordCheck = '비밀번호를 한 번 더 넣어 주세요.';
  else if (form.password !== form.passwordCheck) e.passwordCheck = '비밀번호가 서로 달라요.';
  if (!form.nickname.trim()) e.nickname = '이름을 넣어 주세요.';
  // 필수 약관 동의 (서버도 다시 검사)
  const missing = CONSENT_ITEMS.filter((i) => i.required && !form.agreements[i.id]);
  if (missing.length) e.consent = `${missing.map((i) => i.label).join(' · ')}에 동의해 주세요.`;
  return { ...e, ...contactErrors(form) };
}

export default function SignupPage() {
  const { user, signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '', passwordCheck: '', nickname: '', department: '', ...EMPTY_CONTACT, agreements: {} });
  // touched: 한 번이라도 들어갔다 나온 칸 → 그 칸만 안내를 보여 줌 (처음부터 빨간 글씨가 가득하지 않게). 제출하면 전부
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const departments = useDepartments();

  // 이미 로그인했으면 처음 화면으로 (로그인 화면과 같게, 예전엔 /drive)
  if (user) return <Navigate to="/" replace />;

  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  const onBlur = (e) => setTouched((prev) => ({ ...prev, [e.target.name]: true }));

  const errors = signupErrors(form);
  const shown = (name) => (submitted || touched[name] ? errors[name] : undefined);
  // 입력칸에 붙일 접근성 속성: 틀렸으면 aria-invalid, 안내 글과 연결
  const a11y = (name) => ({ 'aria-invalid': shown(name) ? true : undefined, 'aria-describedby': shown(name) ? `err-${name}` : undefined });

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitted(true);
    if (Object.keys(errors).length) {
      // 첫 번째 틀린 칸으로 커서를 옮겨 준다
      e.currentTarget.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const { passwordCheck: _, ...body } = form;
      // 동의 여부 + 화면이 보여 준 약관 버전 (서버가 지금 버전과 비교)
      await signup({ ...body, ...trimContact(body), username: body.username.trim(), department: body.department || null, consentVersions: currentConsentVersions() });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page auth-page">
      {/* 회원가입 화면도 "회원가입" 글자 없이 TAVO 로고만 (2026-12-07). 화면 읽기 프로그램에는 "TAVO 회원가입" */}
      <h1 className="auth-brand" aria-label="TAVO 회원가입">
        <Logo size={44} className="auth-logo" />
      </h1>
      {/* noValidate: 브라우저 기본 말풍선 대신 칸 아래 우리 안내로 (브라우저마다 모양·문구가 달라서) */}
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <p className="auth-note">
          <small>‘선택’ 표시가 없는 칸은 꼭 넣어 주세요.</small>
        </p>
        <label>
          아이디 <small>영어 소문자·숫자·_ 4~20자</small>
          <input name="username" value={form.username} onChange={onChange} onBlur={onBlur} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} autoFocus {...a11y('username')} />
          <FieldError id="err-username">{shown('username')}</FieldError>
        </label>
        <label>
          비밀번호
          <PasswordInput name="password" value={form.password} onChange={onChange} onBlur={onBlur} autoComplete="new-password" maxLength={PASSWORD_INPUT_MAX} invalid={Boolean(shown('password'))} describedBy={shown('password') ? 'pw-rules err-password' : 'pw-rules'} />
          {/* 규칙은 처음부터 보이고, 입력하는 동안 규칙마다 맞음(초록) · 어긋남(빨강)이 바로 바뀐다 (2026-12-15) */}
          <PasswordRules id="pw-rules" password={form.password} username={form.username.trim()} />
          <FieldError id="err-password">{shown('password')}</FieldError>
        </label>
        <label>
          비밀번호 확인
          <PasswordInput name="passwordCheck" value={form.passwordCheck} onChange={onChange} onBlur={onBlur} autoComplete="new-password" maxLength={PASSWORD_INPUT_MAX} invalid={Boolean(shown('passwordCheck'))} describedBy={shown('passwordCheck') ? 'err-passwordCheck' : undefined} />
          <FieldError id="err-passwordCheck">{shown('passwordCheck')}</FieldError>
        </label>
        <label>
          이름 <small>채팅에 보이는 이름</small>
          <input name="nickname" value={form.nickname} onChange={onChange} onBlur={onBlur} maxLength={20} {...a11y('nickname')} />
          <FieldError id="err-nickname">{shown('nickname')}</FieldError>
        </label>
        <label>
          부서 <small>선택</small>
          <select name="department" value={form.department} onChange={onChange}>
            <option value="">부서 없음</option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>{d.name}</option>
            ))}
          </select>
        </label>
        <ContactFields form={form} onChange={onChange} onBlur={onBlur} errorOf={shown} />
        {/* 약관 동의 (필수 2개, 2026-12-15). 안내는 제출했을 때만 */}
        <ConsentFields agreements={form.agreements} onChange={(agreements) => setForm((prev) => ({ ...prev, agreements }))} error={submitted ? errors.consent : undefined} />
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? '가입 중…' : '가입하기'}</button>
      </form>
      <p className="auth-switch">
        이미 계정이 있으신가요? <Link to="/login" className="auth-switch-link">로그인</Link>
      </p>
    </main>
  );
}
