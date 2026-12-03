// 캘린더 색·스티커 목록. 서버 server/src/modules/calendar/calendar.rules.js 와 같게 유지 (서버가 최종 확인)

// 네이버 캘린더처럼 정해진 색만. DB 에는 이름(key)으로 저장
export const COLORS = [
  { key: 'red', label: '빨강', hex: '#e5484d' },
  { key: 'orange', label: '주황', hex: '#f76b15' },
  { key: 'yellow', label: '노랑', hex: '#e2a400' },
  { key: 'green', label: '초록', hex: '#30a46c' },
  { key: 'teal', label: '청록', hex: '#12a594' },
  { key: 'sky', label: '하늘', hex: '#0090ff' },
  { key: 'blue', label: '파랑', hex: '#3e63dd' },
  { key: 'purple', label: '보라', hex: '#8e4ec6' },
  { key: 'pink', label: '분홍', hex: '#e93d82' },
  { key: 'brown', label: '갈색', hex: '#a07553' },
  { key: 'gray', label: '회색', hex: '#8b8d98' },
];
export const colorHex = (key) => (COLORS.find((c) => c.key === key) ?? COLORS[6]).hex;

// 날짜 스티커 (하루에 하나)
export const STICKERS = [
  { s: '🎂', label: '생일' },
  { s: '🎉', label: '축하' },
  { s: '❤️', label: '기념일' },
  { s: '⭐', label: '중요' },
  { s: '✈️', label: '여행' },
  { s: '🏖️', label: '휴가' },
  { s: '💼', label: '출장' },
  { s: '📚', label: '공부' },
  { s: '🏥', label: '병원' },
  { s: '💊', label: '약' },
  { s: '🍽️', label: '약속' },
  { s: '☕', label: '커피' },
  { s: '🏃', label: '운동' },
  { s: '💰', label: '월급' },
  { s: '🎁', label: '선물' },
  { s: '📌', label: '메모' },
];
