import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { load, peek } from '../lib/fetchCache.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';

// 공문 대장 (서버 /api/documents). 공문 화면 · 캘린더 · 홈이 같이 씀
//   useDocList(filters)   → { data: { docs, total, counts, myOpen }, loaded, error }
//   useDoc(id)            → { doc, error }   자세히 (files, notes, replies, original)
//   useDueDocs(from, to)  → { docs, error }  캘린더: 회신 기한인 내 공문
//   docApi.*              → 서버에 쓰기 (끝나면 실시간 document:changed 로 모든 화면이 다시 받음)

// 서버 규칙과 같게 (worker/src/modules/documents/documents.rules.js)
export const DOC_LIMITS = { title: 100, org: 60, orgRef: 40, body: 5000, cc: 100, signer: 60, files: 10, note: 1000 };
export const DIR_LABEL = { in: '수신', out: '발신' };
export const STATUSES = { in: ['접수', '검토중', '처리완료'], out: ['작성중', '발송완료'] };
export const DONE = { in: '처리완료', out: '발송완료' };
// 철회: 단계 밖의 끝 상태 (수신: 보낸 곳이 철회 / 발신: 발송한 공문을 거둬들임). 사유는 기록에 남음
export const WITHDRAWN = '철회';
export const isClosed = (d) => d.status === DONE[d.dir] || d.status === WITHDRAWN;

let version = 0;
const listeners = new Set();
const bump = () => {
  version += 1;
  listeners.forEach((fn) => fn());
};
socket.on('document:changed', bump);
socket.io.on('reconnect', bump); // 끊겼다 다시 연결될 때만 (첫 연결 때까지 다시 받으면 화면을 열 때마다 두 번 받음)
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const useVersion = () => useSyncExternalStore(subscribe, () => version);

// keep: 주소가 바뀌어 다시 받는 동안 앞의 결과를 그대로 보여 줌 (목록 페이지 넘길 때 깜빡이지 않게)
function useFetched(path, keep = false) {
  const { token } = useAuth();
  const ver = useVersion();
  const key = `${token}|${path}`;
  const [result, setResult] = useState({ key: null, data: null, error: '', loaded: false });
  const first = useRef(true); // 처음 받을 때만 미리 받는 중인 요청을 같이 씀 (fetchCache.load 설명)
  useEffect(() => {
    if (!token || !path) return undefined;
    let alive = true;
    const share = first.current;
    first.current = false;
    load(token, path, { share })
      .then((d) => alive && setResult({ key, data: d, error: '', loaded: true }))
      .catch((err) => alive && setResult((prev) => ({ key, data: prev.key === key ? prev.data : null, error: err.message, loaded: true })));
    return () => {
      alive = false;
    };
  }, [key, token, path, ver]);
  if (result.key === key) return result;
  // 아직 안 왔으면 전에 받아 둔 것(다시 열기 · 미리 받기), 없으면 keep 일 때 앞의 결과
  const hit = peek(token, path);
  if (hit) return { data: hit, error: '', loaded: true, stale: true };
  return { data: keep ? result.data : null, error: '', loaded: false };
}

// 목록 주소 (화면과 미리 받기가 같은 주소를 쓰게)
export function docListPath({ dir = '', status = '', q = '', mine = '', org = '', statuses = [], from = '', to = '', offset = 0, limit = 100 } = {}) {
  const qs = new URLSearchParams(
    Object.entries({ dir, status, q, mine, org, statuses: statuses.join(','), from, to, offset: String(offset), limit: String(limit) }).filter(([, v]) => v && v !== '0'),
  ).toString();
  return `/documents?${qs}`;
}

// filters = { dir, status(상태 · open · done), q, mine, org(상대 기관), statuses([상태]), from, to(공문 일자), offset, limit }
export function useDocList({ dir = '', status = '', q = '', mine = '', org = '', statuses = [], from = '', to = '', offset = 0, limit = 100 } = {}) {
  return useFetched(dir === 'skip' ? null : docListPath({ dir, status, q, mine, org, statuses, from, to, offset, limit }), true); // dir 'skip': 받지 않음 (훅은 늘 불러야 해서)
}

// 상대 기관 목록 (머리줄 걸러내기): [{ org, n }] 많이 주고받은 순
export function useDocOrgs(dir = '') {
  const r = useFetched(`/documents/orgs${dir ? `?dir=${dir}` : ''}`, true);
  return r.data?.orgs ?? [];
}

export function useDoc(id) {
  const r = useFetched(id ? `/documents/${id}` : null);
  return { doc: r.data?.doc ?? null, error: r.error, loaded: r.loaded };
}

export function useDueDocs(from, to) {
  const r = useFetched(from && to ? `/documents/due?from=${from}&to=${to}` : null);
  return { docs: r.data?.docs ?? [], error: r.error };
}

export const docApi = {
  get: (tk, id) => api(`/documents/${id}`, { token: tk }).then((d) => d.doc),
  create: (tk, input) => api('/documents', { token: tk, method: 'POST', body: input }).then((d) => d.doc),
  update: (tk, id, input) => api(`/documents/${id}`, { token: tk, method: 'PATCH', body: input }).then((d) => d.doc),
  status: (tk, id, status, reason = '') => api(`/documents/${id}/status`, { token: tk, method: 'PUT', body: { status, reason } }).then((d) => d.doc), // 발송 취소는 reason 필수
  withdraw: (tk, id, reason) => api(`/documents/${id}/withdraw`, { token: tk, method: 'POST', body: { reason } }).then((d) => d.doc),
  remove: (tk, id) => api(`/documents/${id}`, { token: tk, method: 'DELETE' }),
  note: (tk, id, body) => api(`/documents/${id}/notes`, { token: tk, method: 'POST', body: { body } }).then((d) => d.doc),
  removeNote: (tk, noteId) => api(`/documents/notes/${noteId}`, { token: tk, method: 'DELETE' }).then((d) => d.doc),
  parse: (tk, text) => api('/documents/parse', { token: tk, method: 'POST', body: { text } }),
};

// ── 표시 도우미 ──
export const md = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
// "2026. 12. 9."
export const dotDate = (key) => (key ? `${key.slice(0, 4)}. ${Number(key.slice(5, 7))}. ${Number(key.slice(8, 10))}.` : '');
// 회신 기한 글 (목록 · 홈): 12/21까지 · 모레까지 · 내일까지 · 오늘까지 · 3일 지남 (처리 끝났으면 '')
export function dueLabel(d) {
  if (d.dueIn === null || d.dueIn === undefined) return '';
  if (d.dueIn < 0) return `${-d.dueIn}일 지남`;
  return ['오늘까지', '내일까지', '모레까지'][d.dueIn] ?? `${md(d.dueDate)}까지`;
}
// 남은 날 (자세히 · 채팅 카드에서 날짜 옆): 9일 남음 · 오늘까지 · 3일 지남
export function dueLeft(d) {
  if (d.dueIn === null || d.dueIn === undefined) return '';
  if (d.dueIn < 0) return `${-d.dueIn}일 지남`;
  return d.dueIn === 0 ? '오늘까지' : `${d.dueIn}일 남음`;
}
export const dueTone = (d) => (d.dueIn === null || d.dueIn === undefined ? '' : d.dueIn < 0 ? 'over' : d.dueIn <= 2 ? 'soon' : '');

// 채팅방에 보낼 공문 카드 (WorkCard 가 "공문번호"로 공문 화면 링크를 만듦. 결재 카드의 "문서번호"와 다른 이름)
export const DOC_FIELD = '공문번호';
export function docCard(d, me) {
  return {
    kind: 'request',
    title: d.title,
    fields: [
      [DOC_FIELD, String(d.id)],
      ['문서', `${d.docNo} · ${d.status}`],
      [d.dir === 'in' ? '보낸 곳' : '받는 곳', d.org],
      ...(d.dueDate && !isClosed(d) ? [['회신 기한', `${md(d.dueDate)}${d.dueIn !== null ? ` (${dueLeft(d)})` : ''}`]] : []),
      ...(d.assignee ? [['담당', d.assignee.nickname]] : d.department ? [['담당', d.department]] : []),
    ],
    note: `${me.nickname}님이 공유`,
  };
}
