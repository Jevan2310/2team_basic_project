// 화면 아이콘 (피그마 "AI Chatbot App UI Kit" 시안). 피그마에서 받은 SVG 는 그대로 <img> 로,
// 시안에 없는 것(폴더·나가기·닫기)은 같은 굵기(1.75) 선으로 그려서 글자색(currentColor)을 따라가게 한다.
import home from '../../assets/figma/home.svg';
import chartBar from '../../assets/figma/chart-bar.svg';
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
  'chart-bar': chartBar,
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
  folder: <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
  'sign-out': <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M16 8l4 4-4 4M9 12h11" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};

export default function Icon({ name, size = 24, className = '' }) {
  if (FIGMA[name]) {
    return <img src={FIGMA[name]} width={size} height={size} alt="" aria-hidden="true" className={`icon ${className}`} draggable={false} />;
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
