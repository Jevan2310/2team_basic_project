import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { load, peek } from '../lib/fetchCache.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';

// 주간보고 (서버 /api/reports). 주간보고 화면 · 채팅 /주간보고 · 홈이 같이 씀
//   useReportOverview(week, department) → { data: { week, thisWeek, deadline, closed, mine, lastNext, team, departments }, loaded, error }
//   reportApi.*  → 서버에 쓰기 (끝나면 실시간 report:changed 로 같은 부서 화면이 다시 받음)
// week 는 그 주 월요일 'YYYY-MM-DD' ('' 면 서버가 이번 주로)

// 서버 규칙과 같게 (worker/src/modules/reports/reports.rules.js)
export const REPORT_LIMITS = { done: 1500, next: 1500, issue: 600, feedback: 300, pastWeeks: 12 };

let version = 0;
const listeners = new Set();
const bump = () => {
  version += 1;
  listeners.forEach((fn) => fn());
};
socket.on('report:changed', bump);
socket.io.on('reconnect', bump); // 끊겼다 다시 연결될 때만 (첫 연결 때까지 다시 받으면 화면을 열 때마다 두 번 받음)
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const useVersion = () => useSyncExternalStore(subscribe, () => version);

export function useReportOverview(week = '', department = '') {
  const { token } = useAuth();
  const ver = useVersion();
  const path = reportPath(week, department);
  const key = `${token}|${path}`;
  const [result, setResult] = useState({ key: null, data: null, error: '', loaded: false });
  const first = useRef(true); // 처음 받을 때만 미리 받는 중인 요청을 같이 씀 (fetchCache.load 설명)
  useEffect(() => {
    if (!token) return undefined;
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
  // 아직 안 왔으면 전에 받아 둔 것(다시 열기 · 미리 받기)을 먼저 보여 줌
  const hit = peek(token, path);
  return hit ? { data: hit, error: '', loaded: true, stale: true } : { data: null, error: '', loaded: false };
}
export const reportPath = (week = '', department = '') => `/reports?week=${week}${department ? `&department=${encodeURIComponent(department)}` : ''}`;

export const reportApi = {
  get: (tk, id) => api(`/reports/${id}`, { token: tk }).then((d) => d.report),
  history: (tk, userId) => api(`/reports/user/${userId}`, { token: tk }).then((d) => d.reports),
  // input = { done, next, issue }, submit: 제출 (이미 제출한 보고는 고쳐도 제출 그대로)
  save: (tk, week, input, submit = false) => api(`/reports/week/${week}`, { token: tk, method: 'PUT', body: { ...input, submit } }).then((d) => d.report),
  unsubmit: (tk, id) => api(`/reports/${id}/unsubmit`, { token: tk, method: 'POST' }).then((d) => d.report),
  check: (tk, id, feedback) => api(`/reports/${id}/check`, { token: tk, method: 'POST', body: { feedback } }).then((d) => d.report),
  remind: (tk, week, department) => api('/reports/remind', { token: tk, method: 'POST', body: { week, department } }),
  activity: (tk, week) => api(`/reports/activity?week=${week}`, { token: tk }),
  draft: (tk, week, current) => api(`/reports/draft?week=${week}`, { token: tk, method: 'POST', body: current }),
};

// ── 주 도우미 ──
const pad = (n) => String(n).padStart(2, '0');
const toUtc = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const addDays = (key, n) => new Date(toUtc(key) + n * 86_400_000).toISOString().slice(0, 10);
export function mondayOf(key) {
  const dow = new Date(toUtc(key)).getUTCDay();
  return addDays(key, dow === 0 ? -6 : 1 - dow);
}
const md = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
// "12월 2주차" — 그 주 목요일이 든 달 기준 (달이 걸친 주도 한 달로)
export function weekTitle(week) {
  const thu = addDays(week, 3);
  return `${Number(thu.slice(5, 7))}월 ${Math.ceil(Number(thu.slice(8, 10)) / 7)}주차`;
}
// "12/7 ~ 12/11" (월~금)
export const weekRange = (week) => `${md(week)} ~ ${md(addDays(week, 4))}`;
// 마감 글: "금 18:00 마감 · 2일 남음" / "오늘 18:00 마감" / "마감 지남"
export function deadlineText(deadline, closed, today) {
  if (closed) return '마감 지남';
  const day = deadline.slice(0, 10);
  const left = Math.round((toUtc(day) - toUtc(today)) / 86_400_000);
  if (left === 0) return `오늘 ${deadline.slice(11)} 마감`;
  return `${md(day)}(금) ${deadline.slice(11)} 마감 · ${left}일 남음`;
}
// '2026-12-09 17:42:10' → "12/9 17:42"
export const stamp = (s) => (s ? `${md(s.slice(0, 10))} ${s.slice(11, 16)}` : '');
export const todayStr = () => {
  const t = new Date();
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

// 채팅방에 보낼 보고 카드 (WorkCard 가 "보고번호"로 주간보고 화면 링크를 만듦)
export const REPORT_FIELD = '보고번호';
const firstLines = (s, n = 3) => {
  const lines = s.split('\n').filter((l) => l.trim());
  return lines.slice(0, n).join('\n') + (lines.length > n ? `\n… 외 ${lines.length - n}줄` : '');
};
export function reportCard(r, me) {
  return {
    kind: 'report',
    title: `${me.nickname} 주간보고 · ${weekTitle(r.week)}`,
    fields: [[REPORT_FIELD, String(r.id)], ['이번 주', firstLines(r.done)], ['다음 주', firstLines(r.next)], ...(r.issue ? [['이슈', firstLines(r.issue, 2)]] : [])],
    note: '',
  };
}
