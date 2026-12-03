import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';

// TeamTalk 캘린더의 "내 일정"과 "날짜 스티커" (서버 /api/calendar 에 저장, 본인만 봄)
//   useMyEvents(from, to)   → { events, error }   events: [{ id, title, date, endDate, allDay, start, end, color, memo }]
//   useStickers(from, to)   → { stickers: { 'YYYY-MM-DD': '🎂' }, error }
//   createEvent / updateEvent / deleteEvent / putSticker / removeSticker → 끝나면 목록을 다시 받는다

let version = 0;
const listeners = new Set();
const bump = () => {
  version += 1;
  listeners.forEach((fn) => fn());
};
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function useLoad(path, pick) {
  const { token } = useAuth();
  const ver = useSyncExternalStore(subscribe, () => version);
  const [result, setResult] = useState({ path: '', data: null, error: null });
  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    api(path, { token })
      .then((d) => alive && setResult({ path, data: pick(d), error: null }))
      .catch((err) => alive && setResult({ path, data: null, error: err.message }));
    return () => {
      alive = false;
    };
  }, [path, pick, token, ver]); // pick 은 아래의 바뀌지 않는 함수만 넘긴다
  return result.path === path ? result : { data: null, error: null };
}

const pickEvents = (d) => d.events;
const pickStickers = (d) => Object.fromEntries(d.stickers.map((x) => [x.date, x.sticker]));

export function useMyEvents(from, to) {
  const r = useLoad(`/calendar/events?from=${from}&to=${to}`, pickEvents);
  return { events: r.data ?? [], error: r.error };
}

export function useStickers(from, to) {
  const r = useLoad(`/calendar/stickers?from=${from}&to=${to}`, pickStickers);
  return { stickers: r.data ?? {}, error: r.error };
}

const change = async (fn) => {
  try {
    return await fn();
  } finally {
    bump();
  }
};
export const createEvent = (token, body) => change(() => api('/calendar/events', { method: 'POST', token, body }).then((d) => d.event));
export const updateEvent = (token, id, body) => change(() => api(`/calendar/events/${id}`, { method: 'PATCH', token, body }).then((d) => d.event));
export const deleteEvent = (token, id) => change(() => api(`/calendar/events/${id}`, { method: 'DELETE', token }));
export const putSticker = (token, date, sticker) => change(() => api(`/calendar/stickers/${date}`, { method: 'PUT', token, body: { sticker } }));
export const removeSticker = (token, date) => change(() => api(`/calendar/stickers/${date}`, { method: 'DELETE', token }));

// 여러 날 일정을 from~to 안의 날짜마다 하나씩 (달력 칸에 그리기용)
export function spreadByDay(events, from, to) {
  const out = [];
  for (const e of events) {
    let d = e.date < from ? from : e.date;
    const last = e.endDate > to ? to : e.endDate;
    for (let i = 0; d <= last && i < 62; i += 1) {
      out.push({ ...e, day: d });
      d = nextDay(d);
    }
  }
  return out;
}
export function nextDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
