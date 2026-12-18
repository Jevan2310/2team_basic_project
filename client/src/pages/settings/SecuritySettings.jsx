import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import PasswordPage from '../PasswordPage.jsx';
import EmailSettings from './EmailSettings.jsx';
import OtpSettings from './OtpSettings.jsx';
import PasskeySettings from './PasskeySettings.jsx';

// 설정 › 보안 (2026-12-18): 비밀번호 변경 · 이메일 인증 · OTP 인증 · 패스키 네 줄. 줄을 누르면 바로 아래로 슬라이드되며 펼쳐짐 (한 번에 하나)
//   펼친 줄은 주소에도 남김: /settings/security/<password|email|otp> → 새로 고침 · 링크로 와도 그 줄이 열려 있음
//   줄 오른쪽에 지금 상태 (몇 일 전 변경 · 인증됨 · 켜짐). 펼친 칸에서 뭔가 바꾸면 onChanged 로 상태를 다시 읽음
const ITEMS = [
  { key: 'password', title: '비밀번호 변경', Page: () => <PasswordPage embedded /> },
  { key: 'email', title: '이메일 인증', Page: EmailSettings },
  { key: 'otp', title: 'OTP 인증', Page: OtpSettings },
  { key: 'passkey', title: '패스키', Page: PasskeySettings },
];

export default function SecuritySettings({ token, open }) {
  const navigate = useNavigate();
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
      <ul className="settings-list security-menu">
        {ITEMS.map(({ key, title, Page }) => {
          const isOpen = open === key;
          return (
            <li key={key} className={isOpen ? 'open' : ''}>
              <button type="button" className="settings-item security-menu-row" aria-expanded={isOpen} aria-controls={`sec-panel-${key}`} onClick={() => toggle(key)}>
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
