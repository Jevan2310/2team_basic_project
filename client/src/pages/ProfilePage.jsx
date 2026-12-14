import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { toSquareJpeg } from '../lib/image.js';
import Avatar from '../components/users/Avatar.jsx';
import ContactFields from '../components/users/ContactFields.jsx';
import { contactOf, trimContact } from '../lib/contact.js';
import { FormError } from '../components/auth/AuthFields.jsx';
import { THEMES, getTheme, setTheme } from '../lib/theme.js';

// 내 프로필: 사진 바꾸기·지우기, 이름·연락처 수정 (부서는 보기만 — 관리자가 조직도에서). 바꾸면 서버가 user:updated 로 모두에게 알린다 (연락처는 빼고)
export default function ProfilePage() {
  const { token, user, updateUser } = useAuth();
  // 부서는 여기서 못 바꿈 (관리자가 조직도에서, 2026-12-09) → 폼에는 이름·연락처만
  const [form, setForm] = useState({ nickname: user.nickname, ...contactOf(user) });
  // 성공 안내("저장했어요." 등)는 화면 아래 가운데 작은 팝업으로 잠깐 (2026-12-09, 예전엔 맨 아래 작은 글씨라 잘 안 보였음).
  // 실패 안내는 금방 사라지면 놓치기 쉬워서 저장 버튼 바로 위에 남겨 둔다
  // toast: { text, n, left, bottom, leaving }
  //   n       — 띄울 때마다 +1 (같은 글이 다시 떠도 나타나는 움직임이 새로 돌게 key 로 씀)
  //   left    — 팝업 가운데 x. 브라우저 창 가운데가 아니라 "프로필 칸(폼)" 가운데 (왼쪽 메뉴 줄 때문에 둘이 다름)
  //   bottom  — 화면 아래에서 띄울 거리. 저장 버튼이 화면에 보이면 버튼 바로 위로 올려서 버튼을 안 가리게
  //   leaving — 사라지는 움직임(아래로 내려가며 흐려짐) 중인지. 움직임이 끝나면 지운다
  const [toast, setToast] = useState(null);
  const [error, setError] = useState('');
  // 사진 올리기·지우기 실패 안내는 사진 칸 바로 아래에 (예전엔 맨 아래 저장 버튼 위라 사진 칸에서는 안 보였음, 2026-12-09 점검)
  const [photoError, setPhotoError] = useState('');
  const toastTimers = useRef([]);
  const formRef = useRef(null);
  const clearToastTimers = () => {
    toastTimers.current.forEach(clearTimeout);
    toastTimers.current = [];
  };
  useEffect(() => clearToastTimers, []); // 화면을 떠나면 타이머 정리
  const TOAST_SHOW_MS = 2400; // 보이는 시간
  const TOAST_LEAVE_MS = 200; // 사라지는 움직임 (CSS save-toast-out 과 같은 길이)
  const showToast = (text) => {
    // 위치는 띄우는 순간 한 번 잰다 (2.4초 동안 스크롤해도 따라가진 않음 — 짧아서 충분)
    const formBox = formRef.current?.getBoundingClientRect();
    const button = formRef.current?.querySelector('button[type=submit]')?.getBoundingClientRect();
    const left = formBox ? formBox.left + formBox.width / 2 : window.innerWidth / 2;
    let bottom = 32;
    // 버튼이 화면 아래쪽에 보이고 기본 자리(아래 32px)에 걸리면 → 버튼 위 12px 로
    if (button && button.bottom > 0 && button.top < window.innerHeight && window.innerHeight - button.top < bottom + 60) {
      bottom = window.innerHeight - button.top + 12;
    }
    clearToastTimers();
    setToast((prev) => ({ text, n: (prev?.n ?? 0) + 1, left, bottom, leaving: false }));
    toastTimers.current.push(
      setTimeout(() => setToast((t) => (t ? { ...t, leaving: true } : t)), TOAST_SHOW_MS),
      setTimeout(() => setToast(null), TOAST_SHOW_MS + TOAST_LEAVE_MS),
    );
  };
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  // 화면 테마 (다크 모드, 2026-12-14): 누르면 바로 바뀌고 이 브라우저에 저장 — 아래 저장 버튼과는 따로
  const [theme, setThemeState] = useState(getTheme);
  const pickTheme = (value) => {
    setTheme(value);
    setThemeState(value);
  };

  const unchanged =
    form.nickname.trim() === user.nickname &&
    JSON.stringify(trimContact(form)) === JSON.stringify(contactOf(user));
  const missing = !user.workEmail || !user.officePhone; // 이 칸이 생기기 전에 가입한 사람
  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  // 서버 요청 하나를 돌리고 결과를 안내 문구로 보여 준다. setFail: 실패 안내를 어디에 띄울지 (사진 칸 / 저장 버튼 위)
  const run = async (doRequest, doneText, setFail = setError) => {
    setBusy(true);
    setError('');
    setPhotoError('');
    try {
      const data = await doRequest();
      updateUser(data.user);
      showToast(doneText);
      return data;
    } catch (err) {
      setFail(err.message);
    } finally {
      setBusy(false);
    }
  };

  const onPickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 파일을 다시 골라도 동작하게
    if (!file) return;
    await run(async () => {
      const image = await toSquareJpeg(file);
      return api('/users/me/avatar', { method: 'PUT', body: image, token });
    }, '사진을 변경했어요.', setPhotoError);
  };

  const onRemovePhoto = () => run(() => api('/users/me/avatar', { method: 'DELETE', token }), '사진을 지웠어요.', setPhotoError);

  const onSubmit = async (e) => {
    e.preventDefault();
    const data = await run(
      () =>
        api('/users/me', {
          method: 'PATCH',
          body: { nickname: form.nickname, ...trimContact(form) },
          token,
        }),
      '저장했어요.',
    );
    // 저장되면 칸을 서버에 저장된 값으로 맞춘다 (2026-12-09 점검).
    // 서버가 메일을 소문자로, 앞뒤 빈칸을 빼서 저장하는데 칸은 입력한 그대로라 "바뀐 게 있음"으로 보여
    // 저장 버튼이 계속 켜져 있었음 (예: Name@Company.com → name@company.com)
    if (data?.user) setForm({ nickname: data.user.nickname, ...contactOf(data.user) });
  };

  return (
    <main className="page auth-page">
      <h1>내 프로필</h1>
      {missing && <p className="form-error profile-missing">회사 메일과 사내 전화번호를 넣어 주세요. (필수 칸이 새로 생겼어요)</p>}

      <section className="profile-photo">
        <Avatar user={user} size={96} />
        <div className="profile-photo-buttons">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
            {user.avatarUrl ? '사진 변경' : '사진 올리기'}
          </button>
          {user.avatarUrl && (
            <button type="button" className="secondary" onClick={onRemovePhoto} disabled={busy}>
              사진 지우기
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPickPhoto} />
          <small className="muted">가운데를 정사각형으로 잘라 작게 줄여서 올려요.</small>
          {photoError && <small className="field-error" role="alert">{photoError}</small>}
        </div>
      </section>

      {/* profile-form: 칸마다 옅은 선으로 구분 (2026-12-09) */}
      {/* 칸을 세 묶음으로 나눔 (2026-12-09 포너): 기본 정보 · 이메일 · 연락처. 묶음 사이는 진한 선 + 제목, 묶음 안 칸 사이는 옅은 선 */}
      <form ref={formRef} className="auth-form profile-form" onSubmit={onSubmit}>
        <section className="profile-group" aria-labelledby="pg-basic">
          <h2 id="pg-basic" className="profile-group-title">기본 정보</h2>
        <label>
          이름 <small>채팅에 보이는 이름, 20자까지</small>
          <input name="nickname" value={form.nickname} onChange={onChange} maxLength={20} required />
        </label>
        <label>
          아이디 <small>변경할 수 없어요</small>
          <input value={user.username} disabled />
        </label>
        {/* 비밀번호는 따로 화면에서 (지금 비밀번호 확인이 필요해서) — 2026-12-09 */}
        <p className="profile-password">
          비밀번호 <Link to="/password">비밀번호 변경</Link>
        </p>
        {/* 부서는 보기만 — 관리자가 조직도에서 변경 (2026-12-09 포너). 관리자가 바꾸면 user:updated 로 여기도 바로 바뀜 */}
        <label>
          부서 <small>관리자가 조직도에서 변경해요</small>
          <input value={user.department ?? '부서 없음'} disabled />
        </label>
        </section>
        <section className="profile-group" aria-labelledby="pg-email">
          <h2 id="pg-email" className="profile-group-title">이메일</h2>
          <ContactFields form={form} onChange={onChange} part="email" />
        </section>
        <section className="profile-group" aria-labelledby="pg-phone">
          <h2 id="pg-phone" className="profile-group-title">연락처</h2>
          <ContactFields form={form} onChange={onChange} part="phone" />
        </section>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy || unchanged || !form.nickname.trim()}>저장</button>
      </form>

      {/* 화면 테마: 폼 밖 (저장 버튼 없이 바로 적용) */}
      <section className="profile-group profile-theme" aria-labelledby="pg-theme">
        <h2 id="pg-theme" className="profile-group-title">화면</h2>
        <div className="theme-seg" role="group" aria-label="화면 테마">
          {THEMES.map((t) => (
            <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => pickTheme(t.value)}>
              {t.label}
            </button>
          ))}
        </div>
        <small className="muted">이 브라우저에만 저장돼요. '시스템 따라가기'는 컴퓨터의 밝게 · 어둡게 설정을 따라가요.</small>
      </section>

      {/* 성공 팝업: 화면에 고정, 프로필 칸 가운데·저장 버튼 위, 2.4초 뒤 아래로 내려가며 사라짐. role="status" → 화면 읽기 프로그램도 읽어 줌 */}
      {toast && (
        <div className={`save-toast${toast.leaving ? ' leaving' : ''}`} role="status" key={toast.n} style={{ left: toast.left, bottom: toast.bottom }}>
          <span className="save-toast-check" aria-hidden="true">✓</span>
          {toast.text}
        </div>
      )}
    </main>
  );
}
