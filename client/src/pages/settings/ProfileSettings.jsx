import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import { toSquareJpeg } from '../../lib/image.js';
import Avatar from '../../components/users/Avatar.jsx';
import ContactFields from '../../components/users/ContactFields.jsx';
import GoogleEmailDialog from '../../components/users/GoogleEmailDialog.jsx';
import BotNameDialog from '../../components/users/BotNameDialog.jsx';
import { botNameOf } from '../../../../shared/botName.js';
import { Link } from 'react-router-dom';
import { contactOf } from '../../lib/contact.js';

// 내 정보의 저장 버튼으로 보내는 칸은 이름 · 전화번호만 (2026-12-18)
//   회사 메일: 보기만 — 본인 인증용이라 설정 › 보안 › 이메일 인증에서 바꾸고 인증
//   구글 메일: 이 화면의 "메일" 묶음에서 따로 저장 (GoogleEmailDialog — 드라이브 구글 문서 공유용, 본인 인증과 상관없음)
// → 저장 버튼에 메일을 같이 보내면 다른 곳에서 바꾼 메일을 예전 값으로 되돌릴 수 있어서, 보내는 칸에서 아예 뺀다
const phoneOf = (user) => {
  const { officePhone, mobilePhone } = contactOf(user);
  return { officePhone, mobilePhone };
};
const trimPhone = (form) => ({ officePhone: form.officePhone.trim(), mobilePhone: form.mobilePhone.trim() });
import { FormError } from '../../components/auth/AuthFields.jsx';

// 설정 › 내 정보 (예전 /profile 화면, 2026-12-18 설정 화면 안으로): 사진 바꾸기·지우기, 이름·연락처 수정 (부서는 보기만 — 관리자가 조직도에서).
// 바꾸면 서버가 user:updated 로 모두에게 알린다 (연락처는 빼고)
export default function ProfileSettings() {
  const { token, user, updateUser } = useAuth();
  // 부서는 여기서 못 바꿈 (관리자가 조직도에서, 2026-12-09) → 폼에는 이름·연락처만
  const [form, setForm] = useState({ nickname: user.nickname, ...phoneOf(user) });
  const [googleDialog, setGoogleDialog] = useState(false); // 구글 메일 바꾸기 창
  const [botDialog, setBotDialog] = useState(false); // AI 비서 이름 창 (2026-12-21)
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

  const unchanged =
    form.nickname.trim() === user.nickname &&
    JSON.stringify(trimPhone(form)) === JSON.stringify(phoneOf(user));
  const missing = !user.officePhone; // 이 칸이 생기기 전에 가입한 사람 (회사 메일 없음 안내는 설정 › 보안에서)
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
          body: { nickname: form.nickname, ...trimPhone(form) },
          token,
        }),
      '저장했어요.',
    );
    // 저장되면 칸을 서버에 저장된 값으로 맞춘다 (2026-12-09 점검).
    // 서버가 메일을 소문자로, 앞뒤 빈칸을 빼서 저장하는데 칸은 입력한 그대로라 "바뀐 게 있음"으로 보여
    // 저장 버튼이 계속 켜져 있었음 (예: Name@Company.com → name@company.com)
    if (data?.user) setForm({ nickname: data.user.nickname, ...phoneOf(data.user) });
  };

  return (
    <div className="settings-profile">
      {missing && <p className="form-error profile-missing">사내 전화번호를 넣어 주세요. (필수 칸이 새로 생겼어요)</p>}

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
        {/* 비밀번호 변경은 아래 "보안" 묶음으로 옮김 (2026-12-18) */}
        {/* 부서는 보기만 — 관리자가 조직도에서 변경 (2026-12-09 포너). 관리자가 바꾸면 user:updated 로 여기도 바로 바뀜 */}
        <label>
          부서 <small>관리자가 조직도에서 변경해요</small>
          <input value={user.department ?? '부서 없음'} disabled />
        </label>
        </section>
        {/* 메일 (2026-12-18): 회사 메일은 보기만(보안에서 인증 · 변경), 구글 메일은 여기서 */}
        <section className="profile-group" aria-labelledby="pg-mail">
          <h2 id="pg-mail" className="profile-group-title">메일</h2>
          <div className="profile-mail-row">
            <div>
              <strong>회사 메일</strong>
              <span>{user.workEmail || '없음'}</span>
              <small className="muted">본인 인증에 써요. 바꾸기 · 인증은 <Link to="/settings/security/email">보안 › 이메일 인증</Link>에서 해요.</small>
            </div>
          </div>
          <div className="profile-mail-row">
            <div>
              <strong>
                구글 메일 <small className="muted">선택</small>
              </strong>
              <span>{user.googleEmail || '없음'}</span>
              <small className="muted">드라이브의 구글 문서 · 시트 · 슬라이드를 공유받을 때 써요. 본인 인증과는 상관없어요.</small>
            </div>
            <button type="button" className="secondary" onClick={() => setGoogleDialog(true)}>
              {user.googleEmail ? '변경하기' : '넣기'}
            </button>
          </div>
        </section>
        {/* AI 비서 (2026-12-21): 사람마다 비서 이름을 지음 — 나에게만 보임. 구글 메일처럼 창에서 따로 저장 */}
        <section className="profile-group" aria-labelledby="pg-bot">
          <h2 id="pg-bot" className="profile-group-title">AI 비서</h2>
          <div className="profile-mail-row">
            <div>
              <strong>이름</strong>
              <span>{botNameOf(user)}{!user.botName && <small className="muted"> (기본)</small>}</span>
              <small className="muted">봇 방 · 대화 창 · 알림에서 이 이름으로 불러요. 나에게만 보여요.</small>
            </div>
            <button type="button" className="secondary" onClick={() => setBotDialog(true)}>
              이름 짓기
            </button>
          </div>
        </section>
        <section className="profile-group" aria-labelledby="pg-phone">
          <h2 id="pg-phone" className="profile-group-title">연락처</h2>
          <ContactFields form={form} onChange={onChange} part="phone" />
        </section>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy || unchanged || !form.nickname.trim()}>저장</button>
      </form>

      {/* 보안(비밀번호 · OTP) · 화면 테마는 설정의 다른 항목으로 나눔 (2026-12-18, SettingsPage) */}
      {botDialog && <BotNameDialog current={user.botName} token={token} onClose={() => setBotDialog(false)} onSaved={(u) => updateUser({ botName: u.botName ?? null })} />}
      {googleDialog && <GoogleEmailDialog current={user.googleEmail} token={token} onClose={() => setGoogleDialog(false)} onSaved={(u) => updateUser(u)} />}

      {/* 성공 팝업: 화면에 고정, 프로필 칸 가운데·저장 버튼 위, 2.4초 뒤 아래로 내려가며 사라짐. role="status" → 화면 읽기 프로그램도 읽어 줌 */}
      {toast && (
        <div className={`save-toast${toast.leaving ? ' leaving' : ''}`} role="status" key={toast.n} style={{ left: toast.left, bottom: toast.bottom }}>
          <span className="save-toast-check" aria-hidden="true">✓</span>
          {toast.text}
        </div>
      )}
    </div>
  );
}
