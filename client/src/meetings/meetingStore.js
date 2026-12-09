import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { load, peek } from '../lib/fetchCache.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';

// 회의실 예약 (서버 /api/meetings). 회의실 화면 · 예약 창 · 캘린더 · 홈 · 채팅 /회의실 이 같이 씀
//   useMeetingRooms()          → { rooms, canManage, loaded, error }   회의실 목록 (한 번 받아 나눠 씀)
//   useDayBookings(date)       → { bookings, loaded, error }           그날 모든 회의실 예약 (시간표)
//   useMyMeetings(from, to)    → { bookings, error }                   내가 예약했거나 초대받은 것 (캘린더·홈, 62일까지)
//   meetingApi.*               → 서버에 쓰기 (끝나면 실시간 meeting:changed 로 모든 화면이 다시 받음)
// 실시간: 서버는 "바뀌었다"(meeting:changed)만 보냄 → 여기서 다시 받음

// 서버 규칙과 같게 (worker/src/modules/meetings/meetings.rules.js)
export const MEETING_LIMITS = { open: '08:00', close: '20:00', step: 30, title: 40, memo: 300, attendees: 30, aheadDays: 180, repeat: 12 };

// ── "바뀌었다" 신호 (몇 번째 바뀜인지) ──
let version = 0;
const verListeners = new Set();
const bump = () => {
  version += 1;
  verListeners.forEach((fn) => fn());
};
socket.on('meeting:changed', bump);
socket.io.on('reconnect', bump); // 끊긴 사이 놓친 것 (첫 연결 때는 안 함 — 화면을 열 때마다 두 번 받던 것)
const subscribeVer = (fn) => {
  verListeners.add(fn);
  return () => verListeners.delete(fn);
};
const useVersion = () => useSyncExternalStore(subscribeVer, () => version);

// 주소를 받아 오는 공통 훅: 주소가 바뀌거나 신호가 오면 다시 받음
//   field: 응답에서 꺼낼 칸 ('bookings'), 없으면 응답 그대로 (회의실 목록)
const NO_ROOMS = { rooms: [], canManage: false };
const NONE = [];
const emptyOf = (field) => (field ? NONE : NO_ROOMS);
function useFetched(path, field) {
  const { token } = useAuth();
  const ver = useVersion();
  const key = `${token}|${path}`;
  const [result, setResult] = useState({ key: null, data: emptyOf(field), error: '', loaded: false });
  const first = useRef(true); // 처음 받을 때만 미리 받는 중인 요청을 같이 씀 (fetchCache.load 설명)
  useEffect(() => {
    if (!token || !path) return undefined;
    let alive = true;
    const share = first.current;
    first.current = false;
    load(token, path, { share })
      .then((d) => alive && setResult({ key, data: field ? d[field] : d, error: '', loaded: true }))
      .catch((err) => alive && setResult((prev) => ({ key, data: prev.key === key ? prev.data : emptyOf(field), error: err.message, loaded: true })));
    return () => {
      alive = false;
    };
  }, [key, token, path, field, ver]);
  if (result.key === key) return result;
  // 아직 안 왔으면 전에 받아 둔 것(다시 열기 · 미리 받기)을 먼저
  const hit = peek(token, path);
  return hit ? { data: field ? hit[field] : hit, error: '', loaded: true, stale: true } : { data: emptyOf(field), error: '', loaded: false };
}

export function useMeetingRooms() {
  const r = useFetched('/meetings/rooms', null);
  return { ...r.data, loaded: r.loaded, error: r.error };
}

export function useDayBookings(date) {
  const r = useFetched(date ? `/meetings?date=${date}` : null, 'bookings');
  return { bookings: r.data, loaded: r.loaded, error: r.error };
}

export function useMyMeetings(from, to) {
  const r = useFetched(from && to ? `/meetings/mine?from=${from}&to=${to}` : null, 'bookings');
  return { bookings: r.data, loaded: r.loaded, error: r.error };
}

const json = (token, method, path, body) => api(path, { token, method, body });
export const meetingApi = {
  get: (tk, id) => api(`/meetings/${id}`, { token: tk }).then((d) => d.booking),
  // → { bookings, skipped }. 겹치면 오류(err.code === 'taken'); skipTaken: 겹치는 주는 빼고
  create: (tk, input) => json(tk, 'POST', '/meetings', input),
  update: (tk, id, input) => json(tk, 'PATCH', `/meetings/${id}`, input).then((d) => d.booking),
  cancel: (tk, id, series = false) => json(tk, 'DELETE', `/meetings/${id}${series ? '?series=1' : ''}`),
  leave: (tk, id) => json(tk, 'DELETE', `/meetings/${id}/attend`),
  addRoom: (tk, input) => json(tk, 'POST', '/meetings/rooms', input).then((d) => d.room),
  updateRoom: (tk, id, input) => json(tk, 'PATCH', `/meetings/rooms/${id}`, input).then((d) => d.room),
  removeRoom: (tk, id) => json(tk, 'DELETE', `/meetings/rooms/${id}`),
};

// ── 시간 도우미 ──
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toHM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// 08:00, 08:30 … 19:30 (시간표 칸의 시작 시각)
export const SLOTS = (() => {
  const out = [];
  for (let m = toMin(MEETING_LIMITS.open); m < toMin(MEETING_LIMITS.close); m += MEETING_LIMITS.step) out.push(toHM(m));
  return out;
})();
// 지금 (한국 시간 기준이 아니라 이 컴퓨터 시각 — 회사 화면이라 같다고 봄)
export const nowHM = () => {
  const d = new Date();
  return toHM(d.getHours() * 60 + d.getMinutes());
};
// "1시간 30분"
export const lengthLabel = (start, end) => {
  const m = toMin(end) - toMin(start);
  const h = Math.floor(m / 60);
  return [h && `${h}시간`, m % 60 && `${m % 60}분`].filter(Boolean).join(' ');
};
// "12/10"
export const md = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
export const roomLabel = (room) => `${room.name}${room.location ? ` (${room.location})` : ''}`;

// 채팅방에 보낼 예약 카드 (WorkCard 가 "예약번호"로 회의실 화면 링크를 만듦)
export const BOOKING_FIELD = '예약번호';
export function meetingCard(b, me, weeks = 1) {
  return {
    kind: 'meeting',
    title: b.title,
    fields: [
      [BOOKING_FIELD, String(b.id)],
      ['장소', roomLabel(b.room)],
      ['시간', `${md(b.date)} ${b.start}~${b.end}${weeks > 1 ? ` · 매주 ${weeks}주` : ''}`],
      ...(b.attendees.length ? [['참석', b.attendees.map((p) => p.nickname).join(', ')]] : []),
      ['예약', me.nickname],
    ],
    note: '',
  };
}

// Google 캘린더에 넣을 값
export const googleEventOf = (b) => ({
  title: b.title,
  date: b.date,
  allDay: false,
  start: b.start,
  end: b.end,
  location: roomLabel(b.room),
  description: [b.attendees.length ? `참석: ${b.attendees.map((p) => p.nickname).join(', ')}` : '', b.memo].filter(Boolean).join('\n'),
});
