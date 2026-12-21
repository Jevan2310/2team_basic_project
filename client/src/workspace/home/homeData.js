// 홈 개편 (2026-12-21) 화면들이 같이 쓰는 값 · 함수 (컴포넌트 파일과 나눠 둠 — 빠른 새로고침 규칙)
// 대화방 종류 → 홈에 보이는 짧은 이름
export const TYPE_LABEL = { department: '부서', group: '단체', direct: '1:1', bot: 'AI', onboarding: '안내' };

export const lastAt = (r) => r.lastMessage?.createdAt ?? '';

// 안 읽은 방만, 오래된 순 (먼저 온 대화부터 — 2026-12-21 사용자 요청)
export function unreadList(rooms, counts) {
  return rooms.filter((r) => counts[r.id] > 0).sort((a, b) => lastAt(a).localeCompare(lastAt(b)) || a.id - b.id);
}

// 오늘이면 시각, 어제면 "어제", 그 전이면 날짜
const dayOf = (d) => d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
export function timeLabel(at) {
  if (!at) return '';
  const date = new Date(`${String(at).replace(' ', 'T')}${/[zZ]|[+-]\d\d:?\d\d$/.test(at) ? '' : '+09:00'}`);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (dayOf(date) === dayOf(now)) return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
  if (dayOf(date) === dayOf(new Date(now.getTime() - 86400e3))) return '어제';
  const [, m, d] = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).split('-');
  return `${Number(m)}/${Number(d)}`;
}
