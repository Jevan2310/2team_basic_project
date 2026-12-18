import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import ContactFields from '../components/users/ContactFields.jsx';
import { EMPTY_CONTACT, contactErrors, trimContact } from '../lib/contact.js';
import { FieldError, FormError, PasswordInput, PasswordRules, PASSWORD_INPUT_MAX, passwordError, USERNAME_RULE } from '../components/auth/AuthFields.jsx';
import ConsentFields from '../components/auth/ConsentFields.jsx';
import { CONSENT_ITEMS, currentConsentVersions } from '../../../shared/legal.js';
import { CompanyField, CompanyStep } from '../components/auth/CompanyStep.jsx';
import { useCompany, clearCompany } from '../lib/company.js';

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

// newCompany: 새 회사 만들기의 둘째 단계 (pages/NewCompanyPage.jsx, 멀티 테넌시 2026-12-18) → 같은 칸으로 그 회사의 최종 관리자 계정을 만든다
//   없으면 보통 가입: 지금 회사(lib/company.js)에 가입. 회사가 아직 없으면 로그인 화면(회사 코드 입력)으로
//   onOwnerReady(owner): newCompany 일 때 칸을 다 맞게 채우면 부름 → 다음 단계(회사 메일 인증 코드, NewCompanyPage)로. initialForm: 그 단계에서 돌아왔을 때 채워 둘 값
export default function SignupPage({ newCompany = null, onBack, onOwnerReady, initialForm = null }) {
  const { user, signup } = useAuth();
  const company = useCompany();
  const navigate = useNavigate();
  const [form, setForm] = useState(() => initialForm ?? { username: '', password: '', passwordCheck: '', nickname: '', ...EMPTY_CONTACT, agreements: {} });
  // touched: 한 번이라도 들어갔다 나온 칸 → 그 칸만 안내를 보여 줌 (처음부터 빨간 글씨가 가득하지 않게). 제출하면 전부
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // 가입 요청을 보냄 (2026-12-18 포너): { nickname } → 칸 대신 "승인을 기다려요" 안내. 새로 고침하면 다시 빈 가입 화면 (요청은 서버에 남아 있음)
  const [requested, setRequested] = useState(null);

  // 이미 로그인했으면 처음 화면으로 (로그인 화면과 같게, 예전엔 /drive)
  if (user) return <Navigate to="/" replace />;
  if (requested) return <SignupRequested nickname={requested.nickname} company={company} />;
  // 회사가 없으면(처음이거나 [바꾸기]) 이 화면에서 바로 회사 찾기 → 고르면 채우던 칸 그대로 가입 계속
  if (!newCompany && !company)
    return (
      <main className="page auth-page">
        <h1 className="auth-brand" aria-label="TAVO 회원가입">
          <Logo size={44} className="auth-logo" />
        </h1>
        <CompanyStep />
      </main>
    );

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
      const owner = { ...body, ...trimContact(body), username: body.username.trim(), consentVersions: currentConsentVersions() };
      if (newCompany) return onOwnerReady(owner, form); // 회사 메일 인증 단계로 (만들기는 그다음)
      const result = await signup(owner);
      if (result?.pending) return setRequested({ nickname: result.nickname }); // 승인 대기 → 안내 화면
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
      {newCompany ? (
        <p className="company-line">
          <strong>{newCompany.name}</strong>
          <span className="muted">{newCompany.slug}</span>
          <button type="button" className="company-line-change" onClick={() => onBack(form)}>
            회사 정보 고치기
          </button>
        </p>
      ) : null}
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {/* 이 회사에 가입 — 바꾸면 로그인 화면의 회사 찾기로 */}
        {!newCompany && <CompanyField company={company} onChange={clearCompany} />}
        {newCompany && (
          <p className="company-step-lead">
            이 회사의 <strong>최종 관리자</strong> 계정을 만들어요. 경영지원팀으로 들어가고, 직원은 회사 코드 <strong>{newCompany.slug}</strong> 로 가입해요. <strong>회사 메일</strong>은 다음 단계에서 인증해요 (회사 코드를 잊었을 때 이 메일로 찾아요).
          </p>
        )}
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
        {/* 부서는 고르지 않음 — 가입하면 부서 없음 → '신규 입사자 안내' 방으로 (2026-12-18). 실제 부서는 관리자가 조직도에서 */}
        {/* 가입 승인 (2026-12-18 포너): 가입은 요청 → 최종 관리자가 승인해야 로그인 */}
        {!newCompany && (
          <p className="signup-dept-note">
            가입하면 <strong>최종 관리자의 승인</strong>을 기다려요.
            <br />
            승인되면 <strong>신규 입사자 안내</strong> 방에서 인사팀의 안내를 받고,
            <br />
            부서는 관리자가 정해 줘요.
          </p>
        )}
        <ContactFields form={form} onChange={onChange} onBlur={onBlur} errorOf={shown} />
        {/* 약관 동의 (필수 2개, 2026-12-15). 안내는 제출했을 때만 */}
        <ConsentFields agreements={form.agreements} onChange={(agreements) => setForm((prev) => ({ ...prev, agreements }))} error={submitted ? errors.consent : undefined} />
        <FormError>{error}</FormError>
        <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? (newCompany ? '확인 중…' : '보내는 중…') : newCompany ? '다음: 회사 메일 인증' : '가입 요청 보내기'}</button>
      </form>
      <p className="auth-switch">
        이미 계정이 있으신가요? <Link to="/login" className="auth-switch-link">로그인</Link>
      </p>
    </main>
  );
}

// 가입 요청을 보낸 뒤 화면 (2026-12-18 포너). 아직 계정이 없으니 로그인 링크만 — 승인 전에 로그인하면 "승인을 기다리는 중" 안내가 나옴
function SignupRequested({ nickname, company }) {
  return (
    <main className="page auth-page">
      <h1 className="auth-brand" aria-label="TAVO 가입 요청 완료">
        <Logo size={44} className="auth-logo" />
      </h1>
      <section className="auth-form signup-requested" role="status">
        <h2>가입 요청을 보냈어요</h2>
        {/* 줄은 뜻 단위로 직접 나눔 (좁은 화면에서 "로그인할 / 수 있어요"처럼 끊기지 않게) */}
        <p>
          <strong>{nickname}</strong>님의 가입 요청을
          <br />
          {company?.name ? <strong>{company.name}</strong> : '회사'} 최종 관리자에게 보냈어요.
        </p>
        <p className="muted">
          승인되면 방금 정한 아이디로 로그인해요.
          <br />
          늦어지면 회사 관리자에게 알려 주세요.
        </p>
        <Link to="/login" className="auth-submit-link">
          로그인 화면으로
        </Link>
      </section>
    </main>
  );
}
