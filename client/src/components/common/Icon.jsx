// 화면 아이콘 (피그마 "AI Chatbot App UI Kit" 시안). 피그마에서 받은 SVG 는 그대로 <img> 로,
// 시안에 없는 것(폴더·나가기·닫기·서류·조직도·파일·자물쇠·말풍선)은 같은 굵기(1.75) 선으로 그려서 글자색(currentColor)을 따라가게 한다.
import home from '../../assets/figma/home.svg';
import calendar from '../../assets/figma/calendar.svg';
import gear from '../../assets/figma/gear.svg';
import bell from '../../assets/figma/bell.svg';
import cpuBot from '../../assets/figma/cpu-bot.svg';
import caretDown from '../../assets/figma/caret-down.svg';
import list from '../../assets/figma/list.svg';
import paperclip from '../../assets/figma/paperclip.svg';
import arrowUp from '../../assets/figma/arrow-up.svg';
import info from '../../assets/figma/info.svg';

const FIGMA = {
  home,
  calendar,
  gear,
  bell,
  'cpu-bot': cpuBot, // 28px, 보라색 (봇 프로필)
  'caret-down': caretDown,
  list,
  paperclip,
  'arrow-up': arrowUp, // 흰색 (보내기 버튼 안)
  info,
};

const DRAWN = {
  // 왼쪽 메뉴 "업무" 타일 (2026-12-16 카테고리 정리)
  megaphone: <path d="M3 10.5 19 5v14L3 13.5zM19 5v14M7.5 14.6V17a2.5 2.5 0 0 0 5 0v-1" />, // 확성기 (스피커처럼 보이던 모양 → 나팔 모양, 채팅 말풍선과 헷갈리지 않게)
  stamp: <path d="M9 4h6v3a3 3 0 0 1-1.5 2.6V13h4a1 1 0 0 1 1 1v3h-13v-3a1 1 0 0 1 1-1h4V9.6A3 3 0 0 1 9 7zM5 20.5h14" />,
  mail: <path d="M3.5 6h17v12h-17zM3.5 7l8.5 6 8.5-6" />,
  // 공문: 서류 + 도장(둥근 인) — 봉투 모양은 채팅 · 메시지와 헷갈려서 (2026-12-16)
  'doc-seal': <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h4M14 3l4 4v4M14 3v4h4M9 8.5h3M9 12h4M15.5 20.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM15.5 16.5v2" />,
  clipboard: <path d="M9 3.5h6v3H9zM8.5 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2.5M9 12h6M9 16h4" />,
  door: <path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3.5 21h17M14.5 12h.01" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  'home-line': <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  'chevron-left': <path d="M15 18l-6-6 6-6" />, // 채팅 팝업 대화 → 방 목록 (2026-12-21)
  building: <path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3" />,
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1" />,
  'calendar-line': <path d="M4 6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 10h16M8 3v4M16 3v4" />,
  folder: <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
  'sign-out': <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M16 8l4 4-4 4M9 12h11" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  // 사람 + 더하기 (단체 채팅 초대 버튼)
  'user-plus': <path d="M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 3.5 1.1M18 14v6M15 17h6" />,
  // 휴지통 (단체 채팅 삭제 버튼 — 만든 사람에게만 보임). 같은 선 굵기로 그림
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  // 서류 (업무 메뉴)
  'file-text': <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7zM14 3v4h4M9 12h6M9 16h6" />,
  // 말풍선 (채팅 바로가기, Phosphor ChatCircle 모양 — 피그마 시안에 없어서 같은 굵기로 그림)
  chat: <path d="M12 3a9 9 0 1 1-4.2 17L3.5 21l1.1-4.1A9 9 0 0 1 12 3z" />,
  // 파일 · 자물쇠 (채팅 파일·폴더 카드, 2026-12-07 이모지 정리)
  file: <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7zM14 3v4h4" />,
  table: <path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14" />, // 새 파일 창 — 엑셀 · 구글 시트 (2026-12-21)
  presentation: <path d="M3 4h18M5 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4M12 15v5M8 20h8" />, // 구글 슬라이드
  lock: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />, // 즐겨찾기 대화 (홈 2026-12-21). 채운 별은 CSS fill: currentColor
  // 올리기: 상자 + 위 화살표 (봇에게 파일 주기 — 옆의 드라이브 공유 클립과 헷갈리지 않게, 2026-12-11)
  upload: <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" />,
  // 눈 · 빗금 친 눈 (비밀번호 보기/숨기기, 2026-12-09)
  eye: <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />,
  'eye-off': <path d="M3 3l18 18M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.2 4M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
  // 조직도 (위 1칸 → 아래 2칸)
  org: <path d="M9.5 3h5v4h-5zM3 17h5v4H3zM16 17h5v4h-5zM12 7v5M5.5 17v-2.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1V17" />,
  // 종이비행기 (보내기 버튼, 2026-12-08 결정 ch4 — 채팅 · 위젯 같은 모양)
  send: <path d="M21 3 3 10.5l7 2.5 2.5 7zM10 13l5-5" />,
  // 깃발 (설정 › 문제 신고 · 처리 완료 알림, 2026-12-18)
  flag: <path d="M5 21V4M5 4.5c4.5-2.5 8.5 2.5 14 0v8.5c-5.5 2.5-9.5-2.5-14 0" />,
  // ⋯ (더 보기 메뉴) · — (창 내리기)
  more: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3" />,
  // 시계 (대화 헤더 "최근 공유" 패널 버튼, 2026-12-14) — 시간순 타임라인이라 시계 모양
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2" />,
  // 사람 둘 (대화 헤더 "참여자" 패널 버튼, 2026-12-14)
  users: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2.5 21v-1a6 6 0 0 1 6-6h1a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7.5M18.5 14.5a6 6 0 0 1 3 5.2V21" />,
  minus: <path d="M6 12h12" />,
};

export default function Icon({ name, size = 24, className = '' }) {
  if (FIGMA[name]) {
    return <img src={FIGMA[name]} width={size} height={size} alt="" aria-hidden="true" className={`icon ${className}`} data-icon={name} draggable={false} />;
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`icon ${className}`}
    >
      {DRAWN[name]}
    </svg>
  );
}
