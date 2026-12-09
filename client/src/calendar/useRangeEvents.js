import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { useGoogleStatus } from '../google/googleCalendar.js';
import { googleEvents } from '../google/icalFeed.js';

// 일정 검색용: from~to 의 내 일정(캘린더) · 일시 있는 공지 · 회의실 예약(내 예약·초대) · Google 일정을 한꺼번에
// 서버는 한 번에 62일까지라 그보다 길면 나눠서 받아 합친다 (서버는 그대로)
//   useRangeEvents(from, to) → { mine, notices, meetings, docs(공문 회신 기한), google, error, loading }
const CHUNK = 62; // 한 번에 받는 날 수 (서버 checkRange: daysBetween ≤ 62)

const toUtc = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const addDays = (key, n) => new Date(toUtc(key) + n * 86_400_000).toISOString().slice(0, 10);
// 화면 표시: '2026-12-09' → '2026.12.09'
export const rangeText = (key) => key.replaceAll('-', '.');
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);

// ['2026-12-09','2027-02-08'], ['2027-02-09', …] … (둘 다 포함)
export function splitRange(from, to, size = CHUNK) {
  const out = [];
  for (let a = from; a <= to; a = addDays(a, size)) {
    const b = addDays(a, size - 1);
    out.push([a, b < to ? b : to]);
  }
  return out;
}

const uniqueById = (list) => [...new Map(list.map((e) => [e.id, e])).values()];
const settle = (p) => p.then(
  (list) => ({ list }),
  (err) => ({ list: [], error: err.message }),
);

export function useRangeEvents(from, to) {
  const { token } = useAuth();
  const status = useGoogleStatus();
  const connected = Boolean(status?.connected);
  const key = `${from}~${to}~${connected}`;
  const [result, setResult] = useState({ key: '' });

  useEffect(() => {
    if (!token || to < from) return undefined;
    let alive = true;
    const chunks = splitRange(from, to);
    const each = (load) => Promise.all(chunks.map(([a, b]) => load(a, b))).then((parts) => uniqueById(parts.flat()));
    Promise.all([
      settle(each((a, b) => api(`/calendar/events?from=${a}&to=${b}`, { token }).then((d) => d.events))),
      settle(each((a, b) => api(`/notices/events?from=${a}&to=${b}`, { token }).then((d) => d.events))),
      settle(each((a, b) => api(`/meetings/mine?from=${a}&to=${b}`, { token }).then((d) => d.bookings))),
      settle(each((a, b) => api(`/documents/due?from=${a}&to=${b}`, { token }).then((d) => d.docs))),
      connected ? settle(each((a, b) => googleEvents(token, a, b).then((d) => d.events))) : Promise.resolve({ list: [] }),
    ]).then(([mine, notices, meetings, docs, google]) => {
      if (!alive) return;
      const error = (mine.error && `내 일정: ${mine.error}`) || (notices.error && `공지 일정: ${notices.error}`) || (meetings.error && `회의실 예약: ${meetings.error}`) || (docs.error && `공문 기한: ${docs.error}`) || (google.error && `Google 일정: ${google.error}`) || null;
      setResult({ key, mine: mine.list, notices: notices.list, meetings: meetings.list, docs: docs.list, google: google.list, error });
    });
    return () => {
      alive = false;
    };
  }, [key, token, from, to, connected]);

  if (result.key !== key) return { mine: [], notices: [], meetings: [], docs: [], google: [], error: null, loading: true };
  return { ...result, loading: false };
}
