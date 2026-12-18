// 브라우저가 보내는 긴 글(User-Agent) → 사람이 읽는 짧은 글: "Chrome · Windows"
// 대략만 구분한다 (관리자가 "늘 쓰던 기기인지" 알아보는 용도). 순서가 중요: Edge · Opera · 삼성 인터넷 글에도 Chrome 이, Chrome 글에도 Safari 가 들어 있음
const BROWSERS = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Whale\//, '웨일'],
  [/SamsungBrowser\//, '삼성 인터넷'],
  [/KAKAOTALK/i, '카카오톡'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS = [
  [/iPhone|iPod/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];
const find = (list, ua) => list.find(([re]) => re.test(ua))?.[1];

// 기기 종류 (2026-12-18, 한 계정 PC 1대 · 모바일 1대): 휴대폰 · 태블릿 = mobile, 나머지 = pc
// (아이패드 사파리는 기본 설정에서 맥처럼 보내서 pc 로 잡힐 수 있음)
export function deviceKind(ua) {
  return /iPhone|iPod|iPad|Android|Mobile|Tablet|Silk|Kindle/i.test(String(ua ?? '')) ? 'mobile' : 'pc';
}
export const DEVICE_KIND_LABEL = { pc: 'PC', mobile: '모바일' };

export function deviceLabel(ua) {
  const text = String(ua ?? '');
  if (!text) return '';
  return [find(BROWSERS, text), find(SYSTEMS, text)].filter(Boolean).join(' · ') || '알 수 없는 기기';
}
