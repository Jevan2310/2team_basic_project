import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';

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
socket.on('connect', reload); // 끊긴 사이 놓친 것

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

export const scopeLabel = (n) => (n.scope === 'all' ? '전체' : n.department);
export const NOTICE_LIMITS = { title: 80, body: 2000, files: 5 };

// 채팅방에 보낼 공지 카드 (WorkCard 가 "공지번호"로 공지 화면 링크를 만듦)
export function noticeCard(n, me) {
  return {
    kind: 'notice',
    title: `${n.must ? '[필독] ' : ''}${n.title}`,
    fields: [
      [NOTICE_FIELD, String(n.id)],
      ['대상', scopeLabel(n)],
      ['작성', me.nickname],
    ],
    note: n.body.length > 140 ? `${n.body.slice(0, 140)}…` : n.body,
  };
}
export const NOTICE_FIELD = '공지번호';
