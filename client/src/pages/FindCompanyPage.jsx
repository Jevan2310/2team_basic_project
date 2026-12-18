import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { FloatField, FormError } from '../components/auth/AuthFields.jsx';
import { setCompany } from '../lib/company.js';
import { api } from '../lib/api.js';

// 회사 코드 찾기 (멀티 테넌시, 2026-12-18) — 최종 관리자만
// 최종 관리자의 회사 메일을 넣으면 그 사람이 관리하는 회사 코드를 메일로 보낸다 (서버: POST /api/platform/find-company)
// 없는 메일이어도 같은 안내를 보여 줌 → 남의 메일로 어느 회사를 쓰는지 알아낼 수 없게. 직원은 최종 관리자에게 코드를 물어봄
// 메일 설정이 없는 로컬(시연 모드)에서는 메일 대신 화면에 목록을 보여 줌
export default function FindCompanyPage() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { message, demo, companies? }

  // 로그인한 채로 여기서 회사를 바꾸면 남은 로그인 표가 새 회사에서 거절돼 화면이 멈춤 → 로그인 중에는 들어오지 않게
  if (user) return <Navigate to="/" replace />;

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) return setError('최종 관리자의 회사 메일을 넣어 주세요.');
    setBusy(true);
    try {
      setDone(await api('/platform/find-company', { method: 'POST', body: { email: email.trim() } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page auth-page">
      <h1 className="auth-brand" aria-label="TAVO 회사 코드 찾기">
        <Logo size={44} className="auth-logo" />
      </h1>
      {done ? (
        <div className="auth-form">
          <p className="company-step-lead" role="status">{done.message}</p>
          {done.demo && (
            <div className="auth-notice">
              <small>시연 모드 (메일 설정 없음) — 메일 대신 여기에 보여 드려요.</small>
              {done.companies?.length ? (
                <ul className="company-options">
                  {done.companies.map((c) => (
                    <li key={c.slug}>
                      <Link to="/login" onClick={() => setCompany(c)}>
                        <strong>{c.name}</strong> <span className="muted">{c.slug}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">이 메일이 최종 관리자인 회사가 없어요.</p>
              )}
            </div>
          )}
          <Link to="/login" className="auth-submit auth-submit-link">로그인으로</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={onSubmit} noValidate>
          <p className="company-step-lead">
            <strong>최종 관리자</strong>의 회사 메일을 넣으면, 관리하는 회사의 코드를 메일로 보내 드려요.
            <br />
            <small className="muted">직원이라면 회사의 최종 관리자에게 회사 코드를 물어봐 주세요.</small>
          </p>
          <FloatField id="find-company-email" label="최종 관리자 회사 메일" filled={Boolean(email)}>
            <input id="find-company-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={100} />
          </FloatField>
          <FormError>{error}</FormError>
          <button type="submit" className="auth-submit" disabled={busy}>{busy ? '보내는 중…' : '회사 코드 받기'}</button>
        </form>
      )}
      {!done && (
        <p className="auth-switch">
          <Link to="/login" className="auth-switch-link">로그인으로 돌아가기</Link>
        </p>
      )}
    </main>
  );
}
