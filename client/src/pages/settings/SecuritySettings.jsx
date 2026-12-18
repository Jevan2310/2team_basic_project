import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../auth/useAuth.js';
import PledgeCard from '../../components/security/PledgeCard.jsx';
import PasswordPage from '../PasswordPage.jsx';
import EmailSettings from './EmailSettings.jsx';
import OtpSettings from './OtpSettings.jsx';
import PasskeySettings from './PasskeySettings.jsx';

// 설정 › 보안 (2026-12-18): 비밀번호 변경 · 이메일 인증 · OTP 인증 · 패스키 네 줄. 줄을 누르면 바로 아래로 슬라이드되며 펼쳐짐 (한 번에 하나)
//   펼친 줄은 주소에도 남김: /settings/security/<password|email|otp> → 새로 고침 · 링크로 와도 그 줄이 열려 있음
//   줄 오른쪽에 지금 상태 (몇 일 전 변경 · 인증됨 · 켜짐). 펼친 칸에서 뭔가 바꾸면 onChanged 로 상태를 다시 읽음
// 보안 서약 (2026-12-18): 아직 동의 안 했으면 맨 위에 서약 — 동의 전에는 본인 확인 수단(이메일 · OTP · 패스키) 줄을 못 엶
// 보안 등록 필수(관리자 정책)에 걸려 있으면 위에 안내. 수단을 등록해 풀리면 화면의 내 정보(securityLocked)도 바로 풀어 줌
const ITEMS = [
  { key: 'password', title: '비밀번호 변경', Page: () => <PasswordPage embedded /> },
  { key: 'email', title: '이메일 인증', Page: EmailSettings, needsPledge: true },
  { key: 'otp', title: 'OTP 인증', Page: OtpSettings, needsPledge: true },
  { key: 'passkey', title: '패스키', Page: PasskeySettings, needsPledge: true },
];

export default function SecuritySettings({ token, open }) {
  const navigate = useNavigate();
  const { user, updateUser, logout } = useAuth();
  const [state, setState] = useState(null); // { otp, email, pw }
  const [error, setError] = useState('');

  const fetchInto = useCallback(
    (alive = () => true) =>
      Promise.all([api('/security', { token }), api('/users/me/password-status', { token })])
        .then(([s, pw]) => alive() && setState({ ...s, pw }))
        .catch((err) => alive() && setError(err.message)),
    [token],
  );
  // 처음 + 펼친 줄이 바뀔 때마다 (접으면서 바뀐 상태가 오른쪽에 바로 보이게)
  useEffect(() => {
    let alive = true;
    fetchInto(() => alive);
    return () => {
      alive = false;
    };
  }, [fetchInto, open]);

  // 서버가 알려 준 잠금 상태와 화면의 내 정보를 맞춤 → 풀리면 바로 다른 화면 · 실시간 연결이 돌아옴
  const gateLocked = state?.gate?.locked;
  useEffect(() => {
    if (gateLocked === undefined) return;
    if (Boolean(user?.securityLocked) !== gateLocked) updateUser({ securityLocked: gateLocked });
  }, [gateLocked, user?.securityLocked, updateUser]);
  const pledged = state?.gate?.pledge.agreed;

  const summary = {
    password: state ? `${state.pw.days}일 전 변경` : '',
    email: state ? (state.email.workVerified ? '인증됨' : '인증 안 됨') : '',
    otp: state ? (state.otp.enabled ? '켜짐' : '꺼짐') : '',
    passkey: state ? (state.passkeys.length ? `${state.passkeys.length}개` : '없음') : '',
  };
  const on = { email: state?.email.workVerified, otp: state?.otp.enabled, passkey: state?.passkeys.length > 0 };
  const toggle = (key) => navigate(open === key ? '/settings/security' : `/settings/security/${key}`, { replace: true });

  return (
    <>
      {gateLocked && (
        <div className="security-lock-banner" role="alert">
          <strong>보안 설정을 마쳐야 TAVO를 쓸 수 있어요.</strong>
          <span>
            {pledged ? '이메일 인증 · OTP · 패스키 중 하나를 등록해 주세요.' : '보안 서약에 동의하고, 이메일 인증 · OTP · 패스키 중 하나를 등록해 주세요.'} 등록하면 바로 원래 권한으로 돌아와요.
          </span>
          <button type="button" className="link-button" onClick={logout}>로그아웃</button>
        </div>
      )}
      {state && !pledged && <PledgeCard token={token} onAgreed={() => fetchInto()} />}
      <ul className="settings-list security-menu">
        {ITEMS.map(({ key, title, Page, needsPledge }) => {
          const blocked = needsPledge && state && !pledged;
          const isOpen = open === key && !blocked;
          return (
            <li key={key} className={isOpen ? 'open' : ''}>
              <button
                type="button"
                className="settings-item security-menu-row"
                aria-expanded={isOpen}
                aria-controls={`sec-panel-${key}`}
                onClick={() => toggle(key)}
                disabled={blocked}
                title={blocked ? '보안 서약에 먼저 동의해 주세요' : undefined}
              >
                <span className="settings-item-text">
                  <strong>{title}</strong>
                </span>
                <span className={`security-menu-state ${on[key] ? 'on' : ''}`}>{summary[key]}</span>
                <span className="settings-chevron" aria-hidden="true">›</span>
              </button>
              {/* 펼칠 때만 그림 → 아래로 미끄러지며 나타남 (index.css .slide-panel) */}
              {isOpen && (
                <div className="slide-panel" id={`sec-panel-${key}`} role="region" aria-label={title}>
                  <div className="slide-panel-inner">
                    <Page token={token} onChanged={() => fetchInto()} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {state?.pw?.due && <p className="settings-note">비밀번호를 바꾼 지 90일이 지났어요. 새 비밀번호로 바꿔 주세요.</p>}
      {error && <small className="field-error" role="alert">{error}</small>}
    </>
  );
}
