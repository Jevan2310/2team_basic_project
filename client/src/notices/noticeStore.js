import { useEffect, useState, useSyncExternalStore } from 'react';
import { dayTitle } from '../calendar/dates.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';
import { stripMarkdown } from '../lib/markdown.js';

// 공지 목록 (서버 /api/notices). 사이드바 숫자·홈·공지 화면이 같은 목록을 나눠 씀 → 한 번만 받음
//   useNotices() → { notices(최근 100개), total, canWrite, error, loaded, unread }
//     unread = 내가 대상인데 아직 안 읽은 공지 수 (사이드바·홈, 서버가 전체에서 셈)
//   noticeApi.* → 끝나면 목록을 다시 받음 (실시간 notice:changed 로 다른 사람 화면도)
// 실시간: 서버는 "바뀌었다"(notice:changed)만 보냄 → 여기서 내 권한으로 다시 받음

const EMPTY = { notices: [], total: 0, canWrite: { all: false, departments: [] }, error: '', loaded: false, unread: 0 };
let state = EMPTY;
let token = null;
let inflight = null;
let again = false;
const listeners = new Set();

const setState = (next) => {
  state = next;
  listeners.forEach((fn) => fn());
};

function load() {
  if (!token) return Promise.resolve();
  if (inflight) {
    again = true; // 받는 중에 또 바뀌면 끝난 뒤 한 번 더
    return inflight;
  }
  const current = token;
  inflight = api('/notices', { token: current })
    .then((d) => {
      if (current !== token) return;
      setState({ notices: d.notices, total: d.total, canWrite: d.canWrite, error: '', loaded: true, unread: d.unread });
    })
    .catch((err) => current === token && setState({ ...state, error: err.message, loaded: true }))
    .finally(() => {
      inflight = null;
      if (again) {
        again = false;
        load();
      }
    });
  return inflight;
}

const reload = () => (listeners.size ? load() : Promise.resolve());
socket.on('notice:changed', reload);
socket.io.on('reconnect', reload); // 끊긴 사이 놓친 것 (첫 연결 때는 안 함 — 화면을 열 때마다 두 번 받던 것)

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useNotices() {
  const { token: t } = useAuth();
  useEffect(() => {
    if (t === token) return;
    token = t ?? null;
    setState(EMPTY);
    if (token) load();
  }, [t]);
  return useSyncExternalStore(subscribe, () => state);
}

const change = async (fn) => {
  try {
    return await fn();
  } finally {
    load();
  }
};

export const noticeApi = {
  // 목록 패널: 검색어 q, page(0부터) · size 개씩 → { notices, total }
  search: (tk, { q = '', page = 0, size = 15 } = {}) => api(`/notices?q=${encodeURIComponent(q)}&offset=${page * size}&limit=${size}`, { token: tk }),
  get: (tk, id) => api(`/notices/${id}`, { token: tk }).then((d) => d.notice),
  create: (tk, body) => change(() => api('/notices', { method: 'POST', token: tk, body }).then((d) => d.notice)),
  update: (tk, id, body) => change(() => api(`/notices/${id}`, { method: 'PATCH', token: tk, body }).then((d) => d.notice)),
  remove: (tk, id) => change(() => api(`/notices/${id}`, { method: 'DELETE', token: tk })),
  read: (tk, id) => change(() => api(`/notices/${id}/read`, { method: 'POST', token: tk })),
  remind: (tk, id) => api(`/notices/${id}/remind`, { method: 'POST', token: tk }),
  star: (tk, id, on) => change(() => api(`/notices/${id}/star`, { method: 'PUT', token: tk, body: { on } })),
};

// 공지 → PATCH 로 다시 보낼 값 (고정만 바꿀 때 등)
export const bodyOf = (n, patch = {}) => ({
  scope: n.scope,
  department: n.department,
  title: n.title,
  body: n.body,
  must: n.must,
  pinned: n.pinned,
  fileIds: n.fileIds,
  eventDate: n.eventDate,
  eventStart: n.eventStart,
  eventEnd: n.eventEnd,
  ...patch,
});

// 카드 크기 — 중요하고 아직 안 읽은 공지는 크게, 읽으면 작게
//   big   : ★ 내가 중요 표시 (읽어도 계속 크게) · 안 읽은 필독·고정
//   mid   : 안 읽은 공지 · 읽은 고정 공지
//   small : 읽은 공지 (내 대상이 아닌 공지 포함)
export function cardSize(n) {
  if (n.starred) return 'big';
  if (n.forMe && !n.read) return n.must || n.pinned ? 'big' : 'mid';
  return n.pinned ? 'mid' : 'small';
}
const NEW_DAYS = 3;
// 올린 지 3일이 안 된 공지 (created_at 은 한국 시각 'YYYY-MM-DD HH:MM:SS')
export const isNew = (n, now = Date.now()) => now - Date.parse(`${n.createdAt.replace(' ', 'T')}+09:00`) < NEW_DAYS * 86400000;

// 공지 일시 글자: "12. 10. 목 15:00~16:30" / "12. 30. 수 종일" (일시 없으면 '')
export const whenLabel = (n) => {
  if (!n?.eventDate) return '';
  const time = n.eventStart ? `${n.eventStart}${n.eventEnd ? `~${n.eventEnd}` : ''}` : '종일';
  return `${dayTitle(n.eventDate)} ${time}`;
};

// Google 캘린더에 넣을 값 (일시 있는 공지). 끝 시각이 없으면 1시간짜리로
export function googleEventOf(n) {
  if (!n?.eventDate) return null;
  const plusHour = (t) => `${String(Math.min(Number(t.slice(0, 2)) + 1, 23)).padStart(2, '0')}:${t.slice(3)}`;
  const description = [`[${scopeLabel(n)} 공지]`, stripMarkdown(n.body)].filter(Boolean).join('\n');
  if (!n.eventStart) return { title: n.title, date: n.eventDate, endDate: n.eventDate, allDay: true, description };
  return { title: n.title, date: n.eventDate, allDay: false, start: n.eventStart, end: n.eventEnd ?? plusHour(n.eventStart), description };
}

// 캘린더용: from~to 에 일시가 있는 공지 (내가 대상·내가 쓴 것). 공지가 바뀌면(실시간) 다시 받음
//   → { events: [{ id, title, scope, department, must, read, eventDate, eventStart, eventEnd }], error }
export function useNoticeEvents(from, to) {
  const { token: t } = useAuth();
  const [ver, setVer] = useState(0);
  const [result, setResult] = useState({ key: '', events: [], error: null });
  const key = `${from}~${to}`;
  useEffect(() => {
    const bump = () => setVer((v) => v + 1);
    socket.on('notice:changed', bump);
    socket.io.on('reconnect', bump);
    return () => {
      socket.off('notice:changed', bump);
      socket.io.off('reconnect', bump);
    };
  }, []);
  useEffect(() => {
    if (!t) return undefined;
    let alive = true;
    api(`/notices/events?from=${from}&to=${to}`, { token: t })
      .then((d) => alive && setResult({ key, events: d.events, error: null }))
      .catch((err) => alive && setResult({ key, events: [], error: err.message }));
    return () => {
      alive = false;
    };
  }, [t, from, to, key, ver]);
  return result.key === key ? result : { events: [], error: null };
}

export const scopeLabel = (n) => (n.scope === 'all' ? '전체' : n.department);
export const NOTICE_LIMITS = { title: 80, body: 2000, files: 5 };

// 채팅방에 보낼 공지 카드 (WorkCard 가 "공지번호"로 공지 화면 링크를 만듦)
// 기호(#·**·[]()) 뺀 미리보기 글, max 글자 넘으면 …
const preview = (body, max) => {
  const t = stripMarkdown(body);
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

export function noticeCard(n, me) {
  return {
    kind: 'notice',
    title: `${n.must ? '[필독] ' : ''}${n.title}`,
    fields: [
      [NOTICE_FIELD, String(n.id)],
      ['대상', scopeLabel(n)],
      ...(n.eventDate ? [['일시', whenLabel(n)]] : []),
      ['작성', me.nickname],
    ],
    note: preview(n.body, 140),
  };
}
export const NOTICE_FIELD = '공지번호';
