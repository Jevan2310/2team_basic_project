import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { socket } from '../lib/socket.js';

// 전자결재 서버 연결 (/api/approvals, 서버: worker/src/modules/approval)
//   useApprovalList(box)  → { docs, error, loading }   결재함 (box: todo · mine · draft · progress · done · rejected)
//   useApprovalCounts()   → { todo, mine, … }          결재함별 개수 (사이드바 · 홈 숫자)
//   useApprovalDoc(docNo) → { doc, error, loading }    문서 하나 (서명 이미지까지)
//   useMySignature()      → 저장한 서명 data URL | null
//   usePeople()           → 결재선에 넣을 수 있는 사람 [{ id, nickname, department, position }]
//   createDoc · updateDoc · removeDoc · submitDoc · withdrawDoc · approveDoc · delegateDoc · rejectDoc · saveSignature
// 누가 문서를 바꾸면 서버가 관련된 사람에게 approval:changed → 모든 목록을 다시 받는다

let version = 0;
const listeners = new Set();
const bump = () => {
  version += 1;
  listeners.forEach((fn) => fn());
};
socket.on('approval:changed', bump);
socket.io.on('reconnect', bump);
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const useVersion = () => useSyncExternalStore(subscribe, () => version);

function useLoad(path, pick) {
  const { token } = useAuth();
  const ver = useVersion();
  const [result, setResult] = useState({ key: '', data: null, error: null });
  const key = `${path}#${ver}`;
  useEffect(() => {
    if (!token || !path) return undefined;
    let alive = true;
    api(path, { token })
      .then((d) => alive && setResult({ key, path, data: pick(d), error: null }))
      .catch((err) => alive && setResult({ key, path, data: null, error: err }));
    return () => {
      alive = false;
    };
  }, [path, key, pick, token]);
  // 다시 받는 동안에는 같은 주소의 이전 결과를 그대로 보여 준다 (깜빡이지 않게)
  if (result.path !== path) return { data: null, error: null, loading: Boolean(path) };
  return { data: result.data, error: result.error, loading: result.key !== key };
}

const pickDocs = (d) => d.docs;
const pickCounts = (d) => d.counts;
const pickDoc = (d) => d.doc;
const pickImage = (d) => d.image;
const pickUsers = (d) => d.users;

export function useApprovalList(box) {
  const r = useLoad(`/approvals?box=${box}`, pickDocs);
  return { docs: r.data ?? [], error: r.error?.message ?? null, loading: r.loading };
}
const NO_COUNTS = { todo: 0, mine: 0, draft: 0, progress: 0, done: 0, rejected: 0 };
export function useApprovalCounts() {
  return useLoad('/approvals/counts', pickCounts).data ?? NO_COUNTS;
}
export function useApprovalDoc(docNo) {
  const r = useLoad(docNo ? `/approvals/${encodeURIComponent(docNo)}` : '', pickDoc);
  return { doc: r.data, error: r.error, loading: r.loading };
}
export function useMySignature() {
  return useLoad('/approvals/me/signature', pickImage).data ?? null;
}
export function usePeople() {
  return useLoad('/users', pickUsers).data ?? [];
}

// 내 팀장 (결재선 자동 채움). 내가 팀장이거나 팀에 팀장이 없으면 null
export function myLeader(people, me) {
  if (!me?.department || me.position === '팀장') return null;
  return people.find((p) => p.id !== me.id && p.department === me.department && p.position === '팀장') ?? null;
}
export const personText = (p) => (p ? `${p.nickname} · ${p.department ?? '부서 없음'} ${p.position ?? '사원'}` : '');

// 바꾸기: 끝나면 목록을 다시 받는다 (실패해도)
const change = async (fn) => {
  try {
    return await fn();
  } finally {
    bump();
  }
};
const docPath = (docNo, tail = '') => `/approvals/${encodeURIComponent(docNo)}${tail}`;
export const createDoc = (token, body) => change(() => api('/approvals', { method: 'POST', token, body }).then((d) => d.doc));
export const updateDoc = (token, docNo, body) => change(() => api(docPath(docNo), { method: 'PATCH', token, body }).then((d) => d.doc));
export const removeDoc = (token, docNo) => change(() => api(docPath(docNo), { method: 'DELETE', token }));
export const submitDoc = (token, docNo, body = {}) => change(() => api(docPath(docNo, '/submit'), { method: 'POST', token, body }).then((d) => d.doc));
export const withdrawDoc = (token, docNo) => change(() => api(docPath(docNo, '/withdraw'), { method: 'POST', token, body: {} }).then((d) => d.doc));
export const approveDoc = (token, docNo, body) => change(() => api(docPath(docNo, '/approve'), { method: 'POST', token, body }).then((d) => d.doc));
export const delegateDoc = (token, docNo, body) => change(() => api(docPath(docNo, '/delegate'), { method: 'POST', token, body }).then((d) => d.doc));
export const rejectDoc = (token, docNo, body) => change(() => api(docPath(docNo, '/reject'), { method: 'POST', token, body }).then((d) => d.doc));
export const saveSignature = (token, image) =>
  change(() => (image ? api('/approvals/me/signature', { method: 'PUT', token, body: { image } }) : api('/approvals/me/signature', { method: 'DELETE', token })));

// 채팅 "/휴가" → 휴가신청서를 내 팀장에게 바로 상신 → 카드에 넣을 문서번호 · 결재선
export async function submitVacation(token, me, v) {
  const { users } = await api('/users', { token });
  const leader = myLeader(users, me);
  if (!leader) return { ok: false, message: '결재선을 자동으로 정할 수 없어요 (내 팀장이 없거나 내가 팀장). 결재 화면에서 결재자를 골라 기안해 주세요.' };
  const md = (k) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
  const title = `${v.type} 신청 (${md(v.from)}${v.from === v.to ? '' : ` ~ ${md(v.to)}`})`;
  try {
    const doc = await createDoc(token, { form: 'vacation', title, values: { type: v.type, from: v.from, to: v.to, reason: v.reason, proxy: v.proxy }, line: [leader.id], submit: true });
    return { ok: true, docNo: doc.id, line: doc.line.slice(1) };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// 업무 카드를 보내기 전에: 휴가면 먼저 상신하고 카드 값에 문서번호 · 결재선을 붙인다 (그 밖의 카드는 그대로)
export async function prepareCard(token, me, kind, v) {
  if (kind !== 'vacation') return { ok: true, values: v };
  const r = await submitVacation(token, me, v);
  return r.ok ? { ok: true, values: { ...v, docId: r.docNo, line: r.line } } : r;
}

// 결재 알림: 내 차례가 왔을 때 · 내 기안이 끝났을 때 오른쪽 아래 안내
export function useApprovalAlerts(toast) {
  const { user } = useAuth();
  const myId = user?.id;
  useEffect(() => {
    if (!myId) return undefined;
    const on = (e) => {
      if (e.by?.id === myId) return;
      if (e.next === myId) toast(`결재 차례예요 — ${e.title} (${e.by?.name} ${e.action})`);
      else if (e.drafterId === myId && ['최종 승인', '전결', '반려'].includes(e.action)) toast(`내 기안 ${e.action} — ${e.title} (${e.by?.name})`);
    };
    socket.on('approval:changed', on);
    return () => socket.off('approval:changed', on);
  }, [myId, toast]);
}
