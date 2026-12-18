import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, useParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Avatar from '../components/users/Avatar.jsx';
import Icon from '../components/common/Icon.jsx';
import ProfileSettings from './settings/ProfileSettings.jsx';
import SecuritySettings from './settings/SecuritySettings.jsx';
import ThemeSettings from './settings/ThemeSettings.jsx';
import ReportSettings from './settings/ReportSettings.jsx';
import { api } from '../lib/api.js';

// 설정 (2026-12-18) — 애플 "설정"처럼 왼쪽에서 항목을 고르면 오른쪽에 그 설정.
//   /settings            넓은 화면: 왼쪽 목록 + 첫 항목(내 정보) / 휴대폰: 목록만
//   /settings/:section   넓은 화면: 목록 + 그 항목 / 휴대폰: 그 항목만 (위에 ‹ 설정)
//   /settings/:section/:sub  항목 안에서 펼친 줄 (보안 › 비밀번호 변경 · 이메일 인증 · OTP 인증 — 그 자리에서 아래로 펼쳐짐)
// 왼쪽 줄의 ⚙ 를 누르면 바로 여기로 (예전 작은 창 · /profile 화면 대신). 항목이 늘면 SECTIONS 에 한 줄
const SECTIONS = [
  { key: 'profile', title: '내 정보', desc: '사진 · 이름 · 연락처', Page: ProfileSettings },
  {
    key: 'security',
    title: '보안',
    desc: '비밀번호 · 본인 인증 · 기기 관리',
    icon: 'lock',
    Page: SecuritySettings, // 세 줄, 누르면 아래로 펼침 (open = 펼친 줄)
    subs: ['password', 'email', 'otp', 'passkey', 'devices'], // devices: 기기 관리 (PC 1대 · 모바일 1대, 2026-12-18)
  },
  { key: 'display', title: '화면', desc: '밝게 · 어둡게', icon: 'eye', Page: ThemeSettings },
  { key: 'report', title: '문제 신고', desc: '안 되는 곳 알리기 · 내 신고', icon: 'flag', Page: ReportSettings }, // 2026-12-18, 관리자 답변이 오면 '새 답변' (아이콘은 다른 항목처럼 회색)
];

export default function SettingsPage() {
  const { user, token } = useAuth();
  const { section, sub: subKey } = useParams();
  // 문제 신고에 처리 완료 답변이 왔는데 아직 안 봄 → 목록에 '새 답변' (문제 신고 화면을 열면 0)
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (user.securityLocked) return undefined;
    let alive = true;
    api('/ops-reports/unread', { token })
      .then((d) => alive && setUnread(d.unread))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token, user.securityLocked]);
  if (section === 'email') return <Navigate to="/settings/security/email" replace />; // 잠깐 있던 이메일 항목 주소
  if (section === 'security' && subKey === 'browsers') return <Navigate to="/settings/security/devices" replace />; // 기억된 브라우저 → 기기 관리로 합침 (2026-12-18)
  const current = SECTIONS.find((s) => s.key === (section ?? 'profile'));
  if (!current) return <Navigate to="/settings" replace />;
  if (subKey && !current.subs?.includes(subKey)) return <Navigate to={`/settings/${current.key}`} replace />;
  const { Page } = current;
  const who = [user.department, user.title ?? user.position].filter(Boolean).join(' · ');
  // 고른 항목에 불. /settings (항목 없이) 이면 넓은 화면에 보이는 내 정보에 불
  const navClass = (key) => () => `settings-item ${current.key === key ? 'active' : ''}`;

  return (
    <main className={`settings-page ${section ? 'has-section' : ''}`}>
      <nav className="settings-nav" aria-label="설정 항목">
        <h1>설정</h1>
        {/* 맨 위: 내 정보 (애플 설정의 계정 칸처럼 사진 + 이름) — 보안 등록 필수에 걸려 있으면 보안만 보여 줌 */}
        {!user.securityLocked && (
        <ul className="settings-list">
          <li>
            <NavLink to="/settings/profile" className={() => `${navClass('profile')()} settings-me`}>
              <Avatar user={user} size={44} />
              <span className="settings-item-text">
                <strong>{user.nickname}</strong>
                <small>{who || '사진 · 이름 · 연락처'}</small>
              </span>
              <span className="settings-chevron" aria-hidden="true">›</span>
            </NavLink>
          </li>
        </ul>
        )}
        <ul className="settings-list">
          {SECTIONS.filter((s) => s.icon && (!user.securityLocked || s.key === 'security')).map((s) => (
            <li key={s.key}>
              <NavLink to={`/settings/${s.key}`} className={navClass(s.key)}>
                {/* 아이콘은 회색 한 가지 (2026-12-18 종환님: 색이 너무 많음) */}
                <span className="settings-icon" aria-hidden="true">
                  <Icon name={s.icon} size={17} />
                </span>
                <span className="settings-item-text">
                  <strong>{s.title}</strong>
                  <small>{s.desc}</small>
                </span>
                {s.key === 'report' && unread > 0 && <span className="settings-badge">새 답변 {unread}</span>}
                <span className="settings-chevron" aria-hidden="true">›</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <section className="settings-detail" aria-labelledby="settings-title">
        <Link to="/settings" className="settings-back">‹ 설정</Link>
        <h2 id="settings-title" className="settings-title">{current.title}</h2>
        <Page key={current.key} token={token} open={subKey ?? null} onUnread={setUnread} />
      </section>
    </main>
  );
}
