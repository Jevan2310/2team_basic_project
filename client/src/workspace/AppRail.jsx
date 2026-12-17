import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Avatar from '../components/users/Avatar.jsx';
import Icon from '../components/common/Icon.jsx';
import Logo from '../components/common/Logo.jsx';
import { isAdmin } from '../lib/roles.js';
import { useResetCount } from '../lib/useResetCount.js';
import { useNotices } from '../notices/noticeStore.js';
import { useApprovalCounts } from './approvalApi.js';
import { FAVORITE_OPTIONS, MAX_FAVORITES, useRailFavorites } from './railFavorites.js';
import { THEMES, getTheme, setTheme } from '../lib/theme.js';

// 맨 왼쪽 아이콘 줄 (피그마 시안의 Slim App Sidebar) — Dock 처럼 (2026-12-16):
//   위 = 홈 · 드라이브 · 채팅(내 부서방) (늘 그대로) / 가운데 = 즐겨찾기 (사람마다 고름: 공지 · 결재 · 공문 · 주간 보고 · 회의실 · 캘린더, railFavorites.js)
//   그 아래 조직도 (고정) / 맨 아래 = 관리자 · ⚙ 설정 · 로그아웃. ⚙ 설정을 누르면 작은 창: 내 정보 · [프로필 변경] · 화면 테마
//   (예전 상태 화면 버튼 → 설정으로, 맨 아래 프로필 사진도 설정 안으로 — 2026-12-16 팀 논의) 예전 위쪽 메뉴(메신저 · 드라이브 · 상태 · 프로필 · 로그아웃)를 옮겨 왔다.
// 휴대폰(아래 막대): 홈 · 드라이브 · 채팅 · 즐겨찾기 앞 3개 · [더보기] — 조직도 · 즐겨찾기 고르기 · 관리자 · 프로필 · 로그아웃은 더보기 시트로 (넘치지 않게)
// onClickCapture: 저장 안 한 편집 탭이 있을 때 드라이브를 떠나면 한 번 묻기 (App.jsx 의 guardLeave)
export default function AppRail({ onClickCapture }) {
  const { user, token, logout } = useAuth();
  const resetCount = useResetCount(token, isAdmin(user)); // 관리자: 비밀번호 찾기 요청 수 (🔒 빨간 숫자)
  const { pathname } = useLocation();
  const chatActive = pathname === '/chat' || pathname.startsWith('/rooms/'); // 채팅방을 보고 있으면 채팅 칸에 불
  const item = ({ isActive }) => `rail-btn ${isActive ? 'active' : ''}`;
  const { items: favorites, keys: favoriteKeys, save: saveFavorites } = useRailFavorites(user.id);
  const [editing, setEditing] = useState(false);
  const [more, setMore] = useState(false); // 휴대폰 더보기 시트
  const [settings, setSettings] = useState(false); // ⚙ 설정 창
  const [tip, setTip] = useState(null); // 마우스를 올린 칸의 이름 (Dock 처럼 옆에 말풍선)
  const { unread: noticeCount } = useNotices();
  const approvalCounts = useApprovalCounts();
  const badge = { notice: noticeCount, approval: approvalCounts.todo }; // 사이드바 업무 타일과 같은 숫자

  return (
    <nav className="app-rail" aria-label="주 메뉴" onClickCapture={onClickCapture}>
      <div className="rail-top">
        <Link to="/" className="rail-logo" aria-label="TAVO 처음으로"><Logo size={32} text={false} /></Link>
        <div className="rail-group">
          <RailLink to="/" end icon="home-line" label="홈" onTip={setTip} />
          <RailLink to="/drive" icon="folder" label="드라이브" onTip={setTip} />
          {/* 채팅: 누르면 바로 내 부서방 (/chat → MainPage 가 부서방 → 없으면 참여한 단체 채팅 → 없으면 홈으로 보냄) */}
          <RailLink to="/chat" active={chatActive} icon="chat" label="채팅 (내 부서방)" onTip={setTip} />
        </div>
        {/* 즐겨찾기 (Dock): 내가 고른 업무 기능 */}
        {/* 편집 중: 칸들이 살짝 흔들리고(아이폰 홈 화면처럼) ＋ 가 ✓ 로 바뀜 → 글 없이도 "지금 고치는 중" 이 보이게 */}
        <div className={`rail-dock ${editing ? 'editing' : ''}`} aria-label="즐겨찾기">
          {favorites.map((f, i) => (
            <RailLink key={f.key} to={f.to} icon={f.icon} label={f.label} badge={badge[f.key]} onTip={setTip} className={i >= MOBILE_FAVORITES ? 'rail-fav-extra' : ''} />
          ))}
          <div className="rail-dock-edit-wrap rail-desktop-only">
            <button
              type="button"
              className="rail-dock-edit"
              onClick={() => setEditing((v) => !v)}
              onMouseEnter={(e) => showTip(setTip, e, editing ? '다 골랐어요' : '즐겨찾기 더하기 · 빼기')}
              onMouseLeave={() => setTip(null)}
              aria-label={editing ? '즐겨찾기 고르기 끝내기' : '즐겨찾기 고르기'}
              aria-expanded={editing}
              aria-haspopup="dialog"
            >
              <Icon name={editing ? 'check' : 'plus'} size={18} />
            </button>
          </div>
        </div>
        {/* 조직도: 즐겨찾기 바로 아래 (고정). 휴대폰은 더보기 안으로 */}
        <RailLink to="/w/org" icon="org" label="조직도" onTip={setTip} className="rail-desktop-only" />
        <button type="button" className="rail-btn rail-icon rail-more-btn" onClick={() => setMore(true)} aria-label="더보기" aria-haspopup="dialog" aria-expanded={more}>
          <Icon name="more" size={22} className="rail-drawn" />
        </button>
      </div>
      {editing && <FavoritesEditor keys={favoriteKeys} onChange={saveFavorites} onClose={() => setEditing(false)} />}
      {more && (
        <MoreSheet
          user={user}
          admin={isAdmin(user)}
          resetCount={resetCount}
          onPickFavorites={() => {
            setMore(false);
            setEditing(true);
          }}
          onLogout={logout}
          onClose={() => setMore(false)}
        />
      )}
      <div className="rail-group rail-bottom">
        {/* 관리자 페이지: 관리자 이상에게만 (빨간 숫자 = 비밀번호 찾기 요청). 누르면 늘 대시보드 — 요청은 대시보드 '보안 · 로그인 기록'에서 계정 탭으로 */}
        {isAdmin(user) && (
          <NavLink to="/admin" className={item} title={resetCount ? `관리자 페이지 — 비밀번호 찾기 요청 ${resetCount}건` : '관리자 페이지'} aria-label={resetCount ? `관리자 페이지, 비밀번호 찾기 요청 ${resetCount}건` : '관리자 페이지'}>
            <Icon name="lock" className="rail-drawn" />
            {resetCount > 0 && <span className="rail-badge" aria-hidden="true">{resetCount > 9 ? '9+' : resetCount}</span>}
          </NavLink>
        )}
        <div className="rail-settings-wrap">
          <button type="button" className={`rail-btn ${settings ? 'active' : ''}`} onClick={() => setSettings((v) => !v)} title="설정" aria-label="설정" aria-haspopup="dialog" aria-expanded={settings}>
            <Icon name="gear" />
          </button>
          {settings && (
            <div className="rail-settings-pop" role="dialog" aria-label="설정">
              <SettingsBody user={user} onDone={() => setSettings(false)} />
            </div>
          )}
        </div>
        <button type="button" className="rail-btn" onClick={logout} title="로그아웃" aria-label="로그아웃">
          <Icon name="sign-out" className="rail-drawn" />
        </button>
      </div>
      {settings && <ClickAway selector=".rail-settings-wrap" onAway={() => setSettings(false)} />}
      {tip && (
        <span className="rail-tip" style={{ top: tip.top, left: tip.left }} aria-hidden="true">
          {tip.label}
        </span>
      )}
    </nav>
  );
}

const MOBILE_FAVORITES = 3; // 휴대폰 아래 막대에 보이는 즐겨찾기 수 (나머지는 사이드바 업무 타일로)

// 칸 옆에 이름 말풍선 (아이콘 줄은 overflow 로 잘려서 화면 기준 위치로 띄운다)
function showTip(setTip, e, label) {
  const r = e.currentTarget.getBoundingClientRect();
  setTip({ label, top: r.top + r.height / 2, left: r.right + 10 });
}

// 아이콘 한 칸 (이름은 마우스를 올리면 옆 말풍선으로). active 를 주면 그 값으로 (여러 주소를 한 칸이 맡을 때), 아니면 주소로. badge = 오른쪽 위 숫자
function RailLink({ to, end, active, icon, label, badge, onTip, className = '' }) {
  const tipOn = (e) => showTip(onTip, e, label);
  const tipOff = () => onTip(null);
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `rail-btn rail-icon ${className} ${(active ?? isActive) ? 'active' : ''}`}
      aria-label={badge > 0 ? `${label}, 새 항목 ${badge}개` : label}
      onMouseEnter={tipOn}
      onMouseLeave={tipOff}
      onFocus={tipOn}
      onBlur={tipOff}
      onClick={tipOff}
    >
      <Icon name={icon} size={22} className="rail-drawn" />
      {badge > 0 && (
        <span className="rail-badge rail-badge-soft" aria-hidden="true">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </NavLink>
  );
}

// 즐겨찾기 고르기 (아이콘 줄 옆에 뜨는 작은 창): 누른 순서대로 Dock 에 놓임, 최대 MAX_FAVORITES 개. 바깥을 누르거나 Esc 면 닫힘
function FavoritesEditor({ keys, onChange, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.parentElement.contains(e.target)) onClose();
    };
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const full = keys.length >= MAX_FAVORITES;
  const toggle = (k) => onChange(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k]);
  return (
    <div className="rail-fav-pop" ref={ref} role="dialog" aria-label="즐겨찾기 고르기">
      <p className="rail-fav-title">
        즐겨찾기 <small>{keys.length}/{MAX_FAVORITES}</small>
      </p>
      <p className="rail-fav-help">누른 순서대로 왼쪽에 놓여요.</p>
      <ul>
        {FAVORITE_OPTIONS.map((o) => {
          const on = keys.includes(o.key);
          return (
            <li key={o.key}>
              <button type="button" className={`rail-fav-opt ${on ? 'on' : ''}`} onClick={() => toggle(o.key)} disabled={!on && full} aria-pressed={on}>
                <Icon name={o.icon} size={18} />
                <span>{o.label}</span>
                <span className="rail-fav-check" aria-hidden="true">{on ? keys.indexOf(o.key) + 1 : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="rail-fav-done" onClick={onClose}>
        완료
      </button>
    </div>
  );
}

// 설정 내용 (데스크톱 ⚙ 창 · 휴대폰 더보기 공용): 내 정보 + [프로필 변경] + 화면 테마. 나중에 설정 항목이 늘면 여기에
function SettingsBody({ user, onDone }) {
  const [theme, setThemeState] = useState(getTheme);
  return (
    <div className="rail-settings">
      <p className="rail-settings-title">설정</p>
      <div className="rail-settings-me">
        <Avatar user={user} size={40} />
        <span className="rail-settings-who">
          <strong>{user.nickname}</strong>
          <small>{[user.department, user.title ?? user.position].filter(Boolean).join(' · ')}</small>
        </span>
        <Link to="/profile" className="rail-settings-edit" onClick={onDone}>
          프로필 변경
        </Link>
      </div>
      <p className="rail-settings-label">화면</p>
      <div className="rail-theme" role="radiogroup" aria-label="화면 테마">
        {THEMES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={theme === t.value}
            className={theme === t.value ? 'on' : ''}
            onClick={() => {
              setTheme(t.value);
              setThemeState(t.value);
            }}
          >
            {t.value === 'system' ? '시스템' : t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// 바깥을 누르거나 Esc 면 닫기 (selector 안을 누른 건 무시)
function ClickAway({ selector, onAway }) {
  useEffect(() => {
    const onDown = (e) => !e.target.closest(selector) && onAway();
    const onKey = (e) => e.key === 'Escape' && onAway();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [selector, onAway]);
  return null;
}

// 휴대폰 더보기 시트 (아래에서 올라옴): 조직도 · 즐겨찾기 고르기 · 관리자 · 설정(내 정보 · 프로필 변경 · 화면) · 로그아웃 (상태 화면은 뺌, 2026-12-16). 바깥(어두운 곳) · Esc · 항목을 누르면 닫힘
function MoreSheet({ user, admin, resetCount, onPickFavorites, onLogout, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="rail-sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div className="rail-sheet" role="dialog" aria-label="더보기">
        <span className="rail-sheet-handle" aria-hidden="true" />
        <Link to="/w/org" className="rail-sheet-item" onClick={onClose}>
          <Icon name="org" size={20} /> 조직도
        </Link>
        <button type="button" className="rail-sheet-item" onClick={onPickFavorites}>
          <Icon name="plus" size={20} /> 즐겨찾기 고르기
        </button>
        {admin && (
          <Link to={resetCount ? '/admin/accounts' : '/admin'} className="rail-sheet-item" onClick={onClose}>
            <Icon name="lock" size={20} /> 관리자 페이지
            {resetCount > 0 && <span className="rail-sheet-count">{resetCount}</span>}
          </Link>
        )}
        <div className="rail-sheet-settings">
          <SettingsBody user={user} onDone={onClose} />
        </div>
        <button
          type="button"
          className="rail-sheet-item danger"
          onClick={() => {
            onClose();
            onLogout();
          }}
        >
          <Icon name="sign-out" size={20} /> 로그아웃
        </button>
      </div>
    </>
  );
}

