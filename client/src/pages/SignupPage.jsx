import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Logo from '../components/common/Logo.jsx';
import { useDepartments } from '../lib/useDepartments.js';
import ContactFields from '../components/users/ContactFields.jsx';
import { EMPTY_CONTACT, trimContact } from '../lib/contact.js';

export default function SignupPage() {
  const { user, signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '', passwordCheck: '', nickname: '', department: '', ...EMPTY_CONTACT });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const departments = useDepartments();

  if (user) return <Navigate to="/drive" replace />;

  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.passwordCheck) {
      setError('비밀번호 확인이 달라요.');
      return;
    }
    setSubmitting(true);
    try {
      const { passwordCheck: _, ...body } = form;
      await signup({ ...body, ...trimContact(body), username: body.username.trim(), department: body.department || null });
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
      <form className="auth-form" onSubmit={onSubmit}>
        <label>
          아이디 <small>영어 소문자·숫자·_ 4~20자</small>
          <input name="username" value={form.username} onChange={onChange} autoComplete="username" required />
        </label>
        <label>
          비밀번호 <small>6자 이상</small>
          <input name="password" type="password" value={form.password} onChange={onChange} autoComplete="new-password" required />
        </label>
        <label>
          비밀번호 확인
          <input name="passwordCheck" type="password" value={form.passwordCheck} onChange={onChange} autoComplete="new-password" required />
        </label>
        <label>
          이름 <small>채팅에 보이는 이름</small>
          <input name="nickname" value={form.nickname} onChange={onChange} required />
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
        <ContactFields form={form} onChange={onChange} />
        {error && <p className="form-error">{error}</p>}
        <button type="submit" disabled={submitting}>{submitting ? '가입 중…' : '가입하기'}</button>
      </form>
      <p className="auth-switch">
        이미 계정이 있나요? <Link to="/login">로그인</Link>
      </p>
    </main>
  );
}
