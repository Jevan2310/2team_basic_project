import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { FieldError, FormError, PasswordInput, PasswordRules, PASSWORD_INPUT_MAX, passwordError } from '../components/auth/AuthFields.jsx';
import Icon from '../components/common/Icon.jsx';

// 비밀번호 변경 (/password) — 2026-12-09 포너
//   · 내 프로필 → "비밀번호 변경" 로 들어오거나
//   · 관리자가 만들어 준 임시 비밀번호로 로그인했을 때 (user.mustChangePassword) RequireAuth 가 여기로만 보낸다
//     → 새 비밀번호를 정하기 전에는 다른 화면으로 못 감 (서버 requireAuth 도 다른 API 를 403 으로 막음)
// 두 단계 (2026-12-09 포너 요청):
//   ① 지금 비밀번호(임시 비밀번호)를 넣고 "확인" → 서버가 맞다고 해야(POST /users/me/password/verify)
//   ② 새 비밀번호 칸이 열린다 → 바꾸기(PUT /users/me/password) 때 서버가 지금 비밀번호를 한 번 더 확인
//   틀린 횟수는 서버가 한 사람당 15분에 5번까지만 받아 준다 (429)
// embedded: 설정 › 보안 › 비밀번호 변경 안에 넣을 때 (2026-12-18) — 바깥 틀 · 제목 · 아래 돌아가기 링크 없이 (제목 · ‹ 보안 은 설정 화면이 그림)
export default function PasswordPage({ embedded = false }) {
  const { token, user, updateUser, logout } = useAuth();
  const navigate = useNavigate();
  // 들어올 때 값으로 고정: 바꾸고 나면 user.mustChangePassword 가 false 가 되는데,
  // 그때도 "임시 비밀번호로 들어온 사람" 화면(시작하기 버튼)이어야 해서
  const [forced] = useState(() => Boolean(user.mustChangePassword));
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', newPasswordCheck: '' });
  const [verified, setVerified] = useState(false); // ① 지금 비밀번호 확인을 통과했는지
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  // 칸 안내는 제출했을 때만 (짧은 폼이라)
  const errors = {};
  const newPwError = passwordError(form.newPassword, { username: user.username }); // 서버와 같은 규칙 (shared/passwordPolicy.js, 2026-12-15)
  if (!verified) {
    if (!form.currentPassword) errors.currentPassword = forced ? '받은 임시 비밀번호를 넣어 주세요.' : '지금 비밀번호를 넣어 주세요.';
  } else if (newPwError) errors.newPassword = newPwError;
  else if (form.newPassword === form.currentPassword) errors.newPassword = '지금과 다른 비밀번호로 정해 주세요.';
  if (verified && form.newPassword !== form.newPasswordCheck) errors.newPasswordCheck = '새 비밀번호가 서로 달라요.';
  const shown = (name) => (submitted ? errors[name] : undefined);
  const field = (name) => ({ invalid: Boolean(shown(name)), describedBy: shown(name) ? `err-${name}` : undefined });

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitted(true);
    if (Object.keys(errors).length) {
      e.currentTarget.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    setBusy(true);
    // ① 지금 비밀번호 확인 → 맞으면 새 비밀번호 칸을 연다 (안내 표시는 처음부터 다시)
    if (!verified) {
      try {
        await api('/users/me/password/verify', { method: 'POST', token, body: { currentPassword: form.currentPassword } });
        setVerified(true);
        setSubmitted(false);
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }
    // ② 새 비밀번호로 바꾸기
    try {
      const data = await api('/users/me/password', { method: 'PUT', token, body: { currentPassword: form.currentPassword, newPassword: form.newPassword } });
      updateUser({ mustChangePassword: data.user.mustChangePassword });
      setDone(true);
    } catch (err) {
      setError(err.message);
      // 그사이 다른 곳에서 비밀번호가 바뀌었으면 ①부터 다시
      if (err.message === '지금 비밀번호가 틀려요.') restart();
    } finally {
      setBusy(false);
    }
  };

  // ①로 돌아가기 (지금 비밀번호를 다시 넣게)
  const restart = () => {
    setVerified(false);
    setSubmitted(false);
    setForm({ currentPassword: '', newPassword: '', newPasswordCheck: '' });
  };

  const Wrap = embedded ? 'div' : 'main';
  const wrapClass = embedded ? 'settings-password' : 'page auth-page';

  if (done) {
    return (
      <Wrap className={wrapClass}>
        {!embedded && <h1>비밀번호 변경</h1>}
        <div className="auth-form auth-done" role="status">
          <strong>비밀번호를 변경했어요.</strong>
          <p>다음 로그인부터 새 비밀번호를 쓰면 돼요.</p>
          <button type="button" className="auth-submit" onClick={() => navigate(forced ? '/' : '/settings/security', { replace: true })} autoFocus>
            {forced ? '시작하기' : '보안 설정으로'}
          </button>
        </div>
      </Wrap>
    );
  }

  return (
    <Wrap className={wrapClass}>
      {!embedded && <h1>{forced ? '새 비밀번호 정하기' : '비밀번호 변경'}</h1>}
      {forced && (
        <p className="auth-banner" role="note">
          관리자가 만들어 준 <strong>임시 비밀번호</strong>로 로그인했어요.
          <br />
          계속하려면 새 비밀번호를 정해 주세요.
        </p>
      )}
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {/* 아이디를 숨은 칸으로 같이 두면 브라우저 비밀번호 관리자가 "어느 계정의 새 비밀번호인지" 알고 저장해 준다 */}
        <input type="text" name="username" value={user.username} autoComplete="username" readOnly hidden />
        {!verified ? (
          // ① 지금 비밀번호 확인
          <>
            <p className="auth-note">
              {forced ? '받은 임시 비밀번호를 한 번 더 넣어 주세요.' : '본인 확인을 위해 지금 비밀번호를 넣어 주세요.'}
              <br />
              맞으면 새 비밀번호를 정할 수 있어요.
            </p>
            <label>
              {forced ? '임시 비밀번호' : '지금 비밀번호'}
              {/* 자동 커서는 따로 연 화면(/password)에서만. 설정 › 보안 안에서는 줄을 눌러 펼쳤을 뿐이라 커서를 넣지 않음 (2026-12-18 포너) */}
              <PasswordInput name="currentPassword" value={form.currentPassword} onChange={onChange} autoComplete="current-password" maxLength={100} autoFocus={!embedded} {...field('currentPassword')} />
              <FieldError id="err-currentPassword">{shown('currentPassword')}</FieldError>
            </label>
            <FormError>{error}</FormError>
            {/* 지금 비밀번호를 넣기 전에는 꺼 둠 → 넣으면 켜짐 (2026-12-18 포너) */}
            <button type="submit" className="auth-submit" disabled={busy || !form.currentPassword}>{busy ? '확인하는 중…' : '확인'}</button>
          </>
        ) : (
          // ② 새 비밀번호 (지금 비밀번호는 화면에 안 보이게 기억만 — 바꾸기 때 서버가 다시 확인)
          <>
            <p className="auth-verified" role="status">
              <Icon name="lock" size={16} /> 본인 확인이 됐어요. 새 비밀번호를 정해 주세요.
            </p>
            <label>
              새 비밀번호
              <PasswordInput name="newPassword" value={form.newPassword} onChange={onChange} autoComplete="new-password" maxLength={PASSWORD_INPUT_MAX} autoFocus {...field('newPassword')} describedBy={shown('newPassword') ? 'pw-rules err-newPassword' : 'pw-rules'} />
              {/* 규칙은 늘 보이고 입력하는 동안 규칙마다 맞음 · 어긋남이 바로 바뀐다 (2026-12-15) */}
              <PasswordRules id="pw-rules" password={form.newPassword} username={user.username} />
              <FieldError id="err-newPassword">{shown('newPassword')}</FieldError>
            </label>
            <label>
              새 비밀번호 확인
              <PasswordInput name="newPasswordCheck" value={form.newPasswordCheck} onChange={onChange} autoComplete="new-password" maxLength={PASSWORD_INPUT_MAX} {...field('newPasswordCheck')} />
              <FieldError id="err-newPasswordCheck">{shown('newPasswordCheck')}</FieldError>
            </label>
            <FormError>{error}</FormError>
            <button type="submit" className="auth-submit" disabled={busy}>{busy ? '변경하는 중…' : '비밀번호 변경'}</button>
            <p className="auth-find">
              <button type="button" className="link-button" onClick={restart}>지금 비밀번호 다시 넣기</button>
            </p>
          </>
        )}
      </form>
      {!embedded && (
      <p className="auth-switch">
        {forced ? (
          // 바꾸기 싫으면 로그아웃만 (다른 화면으로는 못 감)
          <button type="button" className="link-button" onClick={logout}>로그아웃</button>
        ) : (
          <Link to="/settings/security">설정으로 돌아가기</Link>
        )}
      </p>
      )}
    </Wrap>
  );
}
