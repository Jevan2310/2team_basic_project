import tavoIcon from '../../assets/brand/tavo-icon.svg';

// TAVO 공통 로고: 앱 아이콘 + "TAVO" 글자를 한 줄로. 로그인 · 회원가입 · 메인 헤더(사이드바 맨 위) · 로그아웃 상태 위쪽 메뉴에서 같이 쓴다
// size = 아이콘 크기(px). 글자 크기와 간격은 아이콘 크기에 맞춰 정해진다 (아래 CSS 변수)
// text={false} 이면 아이콘만 (왼쪽 아이콘 줄), icon={false} 이면 글자만 (사이드바 맨 위)
export default function Logo({ size = 32, text = true, icon = true, className = '' }) {
  return (
    <span className={`tavo-logo ${className}`} style={{ '--logo-size': `${size}px` }}>
      {icon && <img src={tavoIcon} width={size} height={size} alt={text ? '' : 'TAVO'} className="tavo-logo-icon" draggable={false} />}
      {text && <span className="tavo-logo-text">TAVO</span>}
    </span>
  );
}
