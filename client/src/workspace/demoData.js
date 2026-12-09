import { createContext, useContext } from 'react';

// 업무 메뉴 시연 데이터 (초안).
// 캘린더의 일부 예시 일정은 아직 서버가 없는 "화면만" 기능이라 예시 데이터로 보여 준다.
// (공지 → notices/, 회의실 예약 → meetings/, 주간보고 → reports/, 공문 → documents/, 결재 → approvalApi.js 는 실제 저장)
// 시연 데이터를 바꾼 것은 이 브라우저 화면에만 잠깐 남고 새로고침하면 처음으로 돌아간다.
// 채팅으로 보내는 카드는 진짜 메시지로 저장된다.
// 모든 이름과 내용은 예시다.

export const DemoContext = createContext(null);
export const useDemo = () => useContext(DemoContext);

// 오늘 날짜 문자열 (YYYY-MM-DD), 화면 표시 ("12월 2일 (수)")
export const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function dateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const day = DAYS[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 (${day})`;
}
export function shiftDay(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

export const EVENT_KINDS = {
  mine: { label: '내 일정', color: '#3e63dd' }, // 실제 저장 (일정마다 색은 사용자가 고름)
  shared: { label: '공유 일정', color: '#64748b' }, // 남이 부서·전체에 공개한 일정 (실제, 보기만)
  meeting: { label: '회의', color: '#3b6fd8' }, // 내 회의실 예약 · 초대받은 회의 (실제, 누르면 회의실 화면)
  document: { label: '공문 기한', color: '#475569' }, // 내 담당 공문의 회신 기한 (실제, 누르면 공문 화면)
  notice: { label: '공지', color: '#d97706' }, // 일시가 있는 실제 공지 (누르면 공지 화면)
  vacation: { label: '휴가', color: '#16a34a' },
  personal: { label: '개인', color: '#9333ea' },
  google: { label: 'Google', color: '#0891b2' }, // 연결한 내 구글 캘린더 (실제)
  holiday: { label: '공휴일', color: '#e5484d' }, // 대한민국 공휴일 (실제, 구글 공개 공휴일 캘린더)
};

// 처음 시연 데이터 (오늘을 기준으로 날짜를 만든다)
export function initialDemo() {
  const t = todayKey();
  return {
    // 전자결재 문서 · 서명은 서버(D1)에 있다 (approvalApi.js). 공지·회의실 예약도 서버 (noticeStore.js · meetingStore.js). 연차 수는 아직 시연 값
    leave: { total: 15, used: 4.5 },
    events: [
      { id: 3, date: shiftDay(t, 5), time: '종일', title: '한지호 연차', kind: 'vacation' },
      { id: 4, date: shiftDay(t, 8), time: '19:00', title: '팀 송년회', kind: 'personal' },
    ],
    status: '근무중',
  };
}

// 상태 표시 (TeamTalk 시안: 근무중 · 회의중 · 외근중 · 휴가)
export const STATUSES = [
  { id: '근무중', dot: '#16a34a' },
  { id: '회의중', dot: '#d97706' },
  { id: '외근중', dot: '#3b6fd8' },
  { id: '휴가', dot: '#9ca3af' },
];
