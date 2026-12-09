import { todayKey } from './demoData.js';
import { DOC_FIELD } from './approval.js';

// 채팅 입력칸의 "/" 명령 (초안). id 가 카드 종류, insert 가 있으면 입력칸에 글만 넣는다
export const SLASH_COMMANDS = [
  { id: 'vacation', cmd: '/휴가', label: '휴가 신청', icon: '', desc: '휴가 신청서 → 결재 + 이 방에 카드' },
  { id: 'meeting', cmd: '/회의실', label: '회의실 예약', icon: '', desc: '회의실 예약 (실제 저장) + 이 방에 카드' },
  { id: 'report', cmd: '/주간보고', label: '주간보고', icon: '', desc: '이번 주 보고 쓰고 이 방에 공유' },
  { id: 'notice', cmd: '/공지', label: '공지', icon: '', desc: '공지 올리기 (실제 저장) + 이 방에 카드' },
  { id: 'bot', cmd: '/봇', label: '봇에게 묻기', icon: '', desc: '"@봇 질문" — 드라이브 문서에서 찾아 답해요', insert: '@봇 ' },
];

const md = (key) => {
  const [, m, d] = key.split('-').map(Number);
  return `${m}/${d}`;
};

// 카드 만들기 창의 처음 값
export function emptyValues(kind, initial = {}) {
  const t = todayKey();
  const base = {
    vacation: { type: '연차', from: t, to: t, reason: '', proxy: '' }, // 보낼 때 서버에 상신하고 받은 문서번호(docId) · 결재선(line)을 붙인다
    report: { done: '', next: '', issue: '' },
    notice: { title: '', body: '', must: false },
  }[kind];
  return { ...base, ...initial };
}

// 입력값 → 채팅 카드 { kind, title, fields, note }
export function buildCard(kind, v, me) {
  if (kind === 'vacation') {
    const range = v.from === v.to ? md(v.from) : `${md(v.from)} ~ ${md(v.to)}`;
    return {
      kind,
      title: `${me.nickname} · ${v.type} ${range}`,
      fields: [...(v.docId ? [[DOC_FIELD, v.docId]] : []), ['기간', range], ['사유', v.reason || '개인 사유'], ...(v.proxy ? [['업무 대행', v.proxy]] : []), ...(v.line?.length ? [['결재선', v.line.join(' → ')]] : [])],
      note: '결재 메뉴에서 진행 상황을 볼 수 있어요',
    };
  }
  if (kind === 'report') {
    return {
      kind,
      title: `${me.nickname} 주간보고 (${md(todayKey())})`,
      fields: [['이번 주', v.done], ['다음 주', v.next], ...(v.issue ? [['이슈', v.issue]] : [])],
      note: '',
    };
  }
  if (kind === 'notice') {
    return { kind, title: `${v.must ? '[필독] ' : ''}${v.title}`, fields: [['작성', me.nickname]], note: v.body };
  }
  return null;
}

// 입력값이 모자라면 안내 글, 괜찮으면 null
export function checkValues(kind, v) {
  if (kind === 'vacation' && v.to < v.from) return '끝나는 날이 시작하는 날보다 앞이에요.';
  if (kind === 'report' && (!v.done.trim() || !v.next.trim())) return '이번 주 한 일과 다음 주 할 일을 적어 주세요.';
  if (kind === 'notice' && !v.title.trim()) return '공지 제목을 적어 주세요.';
  return null;
}

// 시연 데이터에도 반영 (주간보고 현황이 같이 바뀌게). 회의실 예약은 서버 (meetings/), 공지도 서버
export function applyToDemo(demo, kind, v, _me) {
  // 휴가는 서버에 휴가신청서로 상신한다 (prepareCard, 최종 승인되면 서버가 캘린더에 넣음) → 시연 데이터는 그대로
  if (kind === 'report') {
    return { ...demo, reports: demo.reports.map((r) => (r.who === '나' ? { ...r, submitted: true, done: v.done, next: v.next } : r)) };
  }
  return demo;
}

// 구글 캘린더에도 넣을 수 있는 카드 → 서버 POST /api/google/events 에 보낼 값 (그 밖의 카드는 null)
export function googleEventFrom(kind, v) {
  if (kind === 'vacation') {
    return { title: `${v.type}`, date: v.from, endDate: v.to, allDay: true, description: [v.reason && `사유: ${v.reason}`, v.proxy && `업무 대행: ${v.proxy}`].filter(Boolean).join('\n') };
  }
  return null;
}
