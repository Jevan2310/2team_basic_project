import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import Logo from '../components/common/Logo.jsx';
import { FormError } from '../components/auth/AuthFields.jsx';

// 아이디 찾기 · 비밀번호 찾기 (/find?tab=id | password) — 2026-12-09 포너
//   아이디 찾기: 이름 + 회사 메일 → 아이디 일부를 가려서 바로 보여 줌 (예: te**1)
//   비밀번호 찾기: 아이디 + 회사 메일 → 관리자에게 요청이 가고, 관리자가 임시 비밀번호를 만들어 직접 전해 준다
//     (메일을 보낼 수단이 아직 없어서. 임시 비밀번호로 로그인하면 새 비밀번호를 정하는 화면이 먼저 나온다)
const TABS = [
  { key: 'id', label: '아이디 찾기' },
  { key: 'password', label: '비밀번호 찾기' },
];

export default function FindAccountPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'password' ? 'password' : 'id';

  if (user) return <Navigate to="/" replace />;

  return (
    <main className="page auth-page">
      <h1 className="auth-brand" aria-label="TAVO 계정 찾기">
        <Logo size={44} className="auth-logo" />
      </h1>
      <div className="auth-tabs" role="tablist" aria-label="계정 찾기">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`panel-${t.key}`}
            className={tab === t.key ? 'active' : ''}
            onClick={() => setParams({ tab: t.key }, { replace: true })}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* key: 탭을 바꾸면 입력·결과를 새로 (다른 탭에서 넣던 글자가 남지 않게) */}
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'id' ? <FindId key="id" onGoPassword={() => setParams({ tab: 'password' }, { replace: true })} /> : <FindPassword key="password" />}
      </div>
      <p className="auth-switch">
        <Link to="/login">로그인으로 돌아가기</Link>
      </p>
    </main>
  );
}

// 아이디 찾기
function FindId({ onGoPassword }) {
  const [form, setForm] = useState({ nickname: '', workEmail: '' });
  const [found, setFound] = useState(''); // 찾은 아이디 (가려진 것)
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFound('');
    setBusy(true);
    try {
      const data = await api('/auth/find-id', { method: 'POST', body: { nickname: form.nickname.trim(), workEmail: form.workEmail.trim() } });
      setFound(data.username);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={onSubmit}>
      <p className="auth-note">
        가입할 때 넣은 <strong>이름</strong>과 <strong>회사 메일</strong>을 넣으면
        <br />
        아이디를 알려 드려요.
      </p>
      <label>
        이름
        <input name="nickname" value={form.nickname} onChange={onChange} maxLength={20} autoFocus required />
      </label>
      <label>
        회사 메일
        <input name="workEmail" type="email" value={form.workEmail} onChange={onChange} maxLength={254} placeholder="예) name@company.com" autoComplete="email" autoCapitalize="none" spellCheck={false} required />
      </label>
      <FormError>{error}</FormError>
      {found && (
        <div className="auth-result" role="status">
          <span>아이디는</span>
          <strong>{found}</strong>
          <span>예요.</span>
          <small className="muted">다른 사람이 보지 못하게 일부를 가렸어요.</small>
        </div>
      )}
      <button type="submit" className="auth-submit" disabled={busy}>{busy ? '찾는 중…' : '아이디 찾기'}</button>
      {found && (
        <p className="auth-find">
          <Link to="/login">로그인하기</Link>
          <span className="auth-find-sep" aria-hidden="true">|</span>
          <button type="button" className="link-button" onClick={onGoPassword}>비밀번호도 잊었어요</button>
        </p>
      )}
    </form>
  );
}

// 비밀번호 찾기 (관리자에게 요청)
function FindPassword() {
  const [form, setForm] = useState({ username: '', workEmail: '' });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/auth/password-reset', { method: 'POST', body: { username: form.username.trim(), workEmail: form.workEmail.trim() } });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="auth-form auth-done" role="status">
        <strong>관리자에게 요청을 보냈어요.</strong>
        <p>
          관리자가 <strong>임시 비밀번호</strong>를 만들어 직접 알려 드릴 거예요.
          <br />
          그걸로 로그인하면 새 비밀번호를 정하는 화면이 나와요.
        </p>
        <p className="muted">
          <small>
            급하면 관리자에게 바로 연락해 주세요.
            <br />
            같은 요청을 여러 번 보내도 하나로 모여요.
          </small>
        </p>
        <Link to="/login" className="auth-submit auth-link-button">로그인으로</Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={onSubmit}>
      <p className="auth-note">
        <strong>아이디</strong>와 <strong>회사 메일</strong>이 맞으면 관리자에게 요청이 가요.
        <br />
        관리자가 <strong>임시 비밀번호</strong>를 만들어 직접 알려 드려요.
      </p>
      <label>
        아이디
        <input name="username" value={form.username} onChange={onChange} maxLength={20} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required />
      </label>
      <label>
        회사 메일
        <input name="workEmail" type="email" value={form.workEmail} onChange={onChange} maxLength={254} placeholder="예) name@company.com" autoComplete="email" autoCapitalize="none" spellCheck={false} required />
      </label>
      <FormError>{error}</FormError>
      <button type="submit" className="auth-submit" disabled={busy}>{busy ? '보내는 중…' : '관리자에게 요청하기'}</button>
      <p className="auth-find">
        아이디가 기억나지 않나요?{' '}
        {/* 눈에 잘 띄게 보라색 굵은 글씨 + 밑줄 (2026-12-09) */}
        <Link to="/find?tab=id" replace className="auth-find-strong">
          아이디 찾기
        </Link>
      </p>
    </form>
  );
}
