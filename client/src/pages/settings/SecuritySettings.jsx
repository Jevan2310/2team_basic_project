import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../auth/useAuth.js';
import PledgeCard from '../../components/security/PledgeCard.jsx';
import PasswordPage from '../PasswordPage.jsx';
import EmailSettings from './EmailSettings.jsx';
import OtpSettings from './OtpSettings.jsx';
import PasskeySettings from './PasskeySettings.jsx';
import TrustedBrowsers from './TrustedBrowsers.jsx';
import LoginDevices from './LoginDevices.jsx';
import { getTrust } from '../../auth/trustStore.js';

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
  // 로그인된 기기 (2026-12-18, 중복 로그인 허용): 지금 로그인돼 있는 기기 · 브라우저 목록 · 로그아웃시키기
  { key: 'devices', title: '로그인된 기기', Page: LoginDevices },
  // 기억된 브라우저 (2026-12-18, 로그인 2차 인증 — 부팀장): 2차 인증을 건너뛰는 브라우저 목록 · 해제
  { key: 'browsers', title: '기억된 브라우저', Page: TrustedBrowsers },
];

export default function SecuritySettings({ token, open }) {
  const navigate = useNavigate();
  const { user, updateUser, logout } = useAuth();
  const [state, setState] = useState(null); // { otp, email, pw }
  const [error, setError] = useState('');

  const fetchInto = useCallback(
    (alive = () => true) =>
      Promise.all([
        api('/security', { token }),
        api('/users/me/password-status', { token }),
        // 기억된 브라우저 개수 (오른쪽 요약용). 실패해도 나머지 보안 화면은 그대로 보이게 null
        api('/auth/trusted-browsers', { token, headers: getTrust(user?.username) ? { 'X-Trust-Token': getTrust(user?.username) } : undefined }).catch(() => null),
        // 로그인된 기기 개수 (오른쪽 요약용, 2026-12-18). 실패하면 빈칸
        api('/auth/sessions', { token }).catch(() => null),
      ])
        .then(([s, pw, trust, devices]) => alive() && setState({ ...s, pw, trusted: trust?.browsers ?? null, devices: devices?.sessions ?? null }))
        .catch((err) => alive() && setError(err.message)),
    [token, user?.username],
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
    devices: state?.devices ? `${state.devices.length}곳` : '',
    browsers: state?.trusted ? (state.trusted.length ? `${state.trusted.length}개` : '없음') : '',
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
                  {/* 펼치는 동안(높이 0 → 끝) 안쪽 칸이 스크롤되지 않게 (2026-12-18 포너): 비밀번호 칸의 자동 커서(autoFocus)가
                      칸을 보이게 하려고 이 칸을 아래로 스크롤해 버려서, 내용이 위가 잘린 채 나왔다가 거꾸로 끌려 내려오는 것처럼 보였다.
                      overflow: hidden 이라 사람이 스크롤할 일은 없으니 생기는 즉시 0 으로 되돌림 (커서는 그대로 들어감) */}
                  <div className="slide-panel-inner" onScroll={(e) => { e.currentTarget.scrollTop = 0; }}>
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
