// 메인 화면 왼쪽 "업무" 타일 (시연 데이터 아님 — 다 실제 기능). 주소는 /w/:key
// 2026-12-16 중간 발표 뒤 팀 논의: AI 봇은 메뉴에서 빼고(입력칸 🤖 나만 보는 질문으로만), 공지는 업무로 넣어 "업무(타일) / 채팅(방 목록)"을 확 나눈다
// 캘린더는 공지 일시 · 휴가 결재 · 회의실이 모이는 곳이라 업무 타일에도 둔다 (왼쪽 아이콘 줄에도 그대로). 조직도는 아이콘 줄에서만
export const MENUS = [
  { key: 'notice', label: '공지', icon: 'megaphone' },
  { key: 'approval', label: '결재', icon: 'stamp' },
  { key: 'request', label: '공문', icon: 'doc-seal' },
  { key: 'report', label: '주간 보고', icon: 'clipboard' },
  { key: 'meeting', label: '회의실', icon: 'door' },
  { key: 'calendar', label: '캘린더', icon: 'calendar-line' },
];
