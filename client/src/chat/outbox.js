import { useEffect, useState } from 'react';
import { socket } from '../lib/socket.js';
import { currentCompany } from '../lib/company.js';

// 보낼 편지함: 보내는 중이거나 전송에 실패한 내 글 (2026-12-16)
// 예전에는 실패하면 글을 입력칸으로 되돌렸는데, 그사이 다음 글을 쓰고 있었으면 되돌릴 자리가 없어 보낸 글이 사라졌다
// → 실패한 글은 말풍선으로 남겨 두고 "재전송 · 삭제"를 고르게 한다.
// 화면(방) 밖에 두는 이유: 8초 기다리는 사이 다른 방에 가도 실패한 글을 잃지 않게. 페이지 메모리에만 있어서 새로고침하면 비워진다.
//
// 글 하나: { id: 'pending-1', pending: true, failed, reason, afterId, type, content, createdAt, user … }
//   pending  서버에서 확인받지 못한 글 (메뉴 · 안 읽은 숫자 없음)
//   failed   전송 실패 (false 면 전송 중)
//   afterId  보낼 때 화면에 있던 마지막 메시지 번호 → "실패한 줄 알았는데 사실 저장된 글"을 찾을 때 이 뒤만 본다
const boxes = new Map(); // '사람:방' → [글]
const claimed = new Map(); // '사람:방' → 이미 짝을 찾은 진짜 메시지 번호 (같은 내용을 두 번 보냈을 때 하나로 둘을 지우지 않게)
const listeners = new Map(); // '사람:방' → Set(fn)
const EMPTY = [];
let seq = 0;

export const outboxKey = (userId, roomId) => `${currentCompany()?.slug ?? '-'}:${userId}:${roomId}`; // 회사마다 번호가 겹쳐서
const read = (key) => boxes.get(key) ?? EMPTY;
function write(key, list) {
  if (list.length) boxes.set(key, list);
  else boxes.delete(key);
  for (const fn of listeners.get(key) ?? []) fn(read(key));
}

// 이 방의 글 목록. 바뀌면 다시 그린다.
// useSyncExternalStore 를 안 쓰는 이유: 그건 곧바로 따로 그려서, 임시 글이 빠지고 진짜 글이 들어오는 사이 한 번 깜빡일 수 있다.
// 보통 state 로 두면 메시지 목록 바꾸기와 한 번에 그려진다
export function useOutbox(key) {
  const [list, setList] = useState(() => read(key));
  useEffect(() => {
    if (!listeners.has(key)) listeners.set(key, new Set());
    const set = listeners.get(key);
    set.add(setList);
    queueMicrotask(() => setList(read(key))); // 그리고 나서 듣기 시작하기 전에 바뀐 것
    return () => {
      set.delete(setList);
      if (!set.size) listeners.delete(key);
    };
  }, [key]);
  return list;
}

export function addOutgoing(key, message) {
  const item = { ...message, id: `pending-${++seq}`, pending: true, failed: false, reason: '' };
  write(key, [...read(key), item]);
  return item;
}

export const hasOutgoing = (key, id) => read(key).some((m) => m.id === id);

export function patchOutgoing(key, id, patch) {
  if (hasOutgoing(key, id)) write(key, read(key).map((m) => (m.id === id ? { ...m, ...patch } : m)));
}

export function removeOutgoing(key, id) {
  if (hasOutgoing(key, id)) write(key, read(key).filter((m) => m.id !== id));
}

// 서버가 "저장했어요"라고 답한 글: 편지함에서 빼고, 그 번호는 다른 글의 짝으로 쓰지 않게 적어 둔다
export function confirmOutgoing(key, id, serverId) {
  claim(key, serverId);
  removeOutgoing(key, id);
}
function claim(key, serverId) {
  if (!claimed.has(key)) claimed.set(key, new Set());
  claimed.get(key).add(serverId);
}

// 서버에서 온 메시지들 중에 편지함의 글과 같은 것이 있으면 = 답만 못 받았을 뿐 저장된 글 → 편지함에서 뺀다.
// (답보다 새 메시지 알림이 먼저 온 경우, 실패로 끝난 뒤 늦게 도착한 경우, 다시 연결돼 놓친 글을 받은 경우)
// 같은 내용이 여럿이면 전송 중인 것부터 짝짓는다. 다른 방에서 전달해 온 글(forwarded)은 내가 친 글이 아니라 뺌
export function settleOutgoing(key, messages, userId) {
  const list = read(key);
  if (!list.length) return;
  const done = new Set();
  for (const item of [...list].sort((a, b) => Number(a.failed) - Number(b.failed))) {
    const hit = messages.find(
      (m) => m.type === 'text' && m.user?.id === userId && m.id > item.afterId && m.content === item.content && !m.metadata?.forwarded && !claimed.get(key)?.has(m.id),
    );
    if (!hit) continue;
    claim(key, hit.id);
    done.add(item.id);
  }
  if (done.size) write(key, list.filter((m) => !done.has(m.id)));
}

// 방을 나가거나 방이 지워졌을 때
export function clearOutbox(key) {
  claimed.delete(key);
  if (boxes.has(key)) write(key, EMPTY);
}
socket.on('room:deleted', ({ roomId } = {}) => {
  for (const key of [...boxes.keys(), ...claimed.keys()]) if (key.endsWith(`:${roomId}`)) clearOutbox(key);
});
