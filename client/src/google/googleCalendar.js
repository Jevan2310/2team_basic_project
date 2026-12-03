import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';

// 구글 캘린더 연동 (화면 쪽). 서버 /api/google 을 부른다.
// 연결 상태는 앱 전체가 같이 쓴다 (캘린더 화면·홈·카드 만들기 창이 같은 값을 보게)
//   useGoogleStatus()          → null(확인 중) | { configured, connected, email }
//   useGoogleEvents(from, to)  → { events, error }  (연결돼 있을 때만 서버에 물어봄)
//   connectGoogle / disconnectGoogle / addGoogleEvent

let status = null;
let statusFor = null; // 어느 로그인 표로 받은 상태인지 (다른 사람으로 로그인하면 다시 받기)
let version = 0; // 일정을 추가·연결하면 올려서 목록을 다시 받게
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function refreshGoogleStatus(token) {
  statusFor = token;
  return api('/google/status', { token })
    .then((s) => {
      if (statusFor === token) status = s;
    })
    .catch(() => {
      if (statusFor === token) status = { configured: false, connected: false, failed: true };
    })
    .finally(() => {
      version += 1;
      emit();
    });
}

export function useGoogleStatus() {
  const { token } = useAuth();
  const s = useSyncExternalStore(subscribe, () => status);
  useEffect(() => {
    if (token && statusFor !== token) {
      status = null;
      refreshGoogleStatus(token);
    }
  }, [token]);
  return token && statusFor === token ? s : null;
}

export function useGoogleEvents(from, to) {
  const { token } = useAuth();
  const s = useGoogleStatus();
  const ver = useSyncExternalStore(subscribe, () => version);
  const [result, setResult] = useState({ key: '', events: [], error: null });
  const key = `${from}~${to}`;
  const connected = Boolean(s?.connected);

  useEffect(() => {
    if (!connected) return undefined;
    let alive = true;
    api(`/google/events?from=${from}&to=${to}`, { token })
      .then((d) => alive && setResult({ key, events: d.events, error: null }))
      .catch((err) => {
        if (!alive) return;
        setResult({ key, events: [], error: err.message });
        if (err.code === 'google_reconnect' || err.code === 'google_not_connected') refreshGoogleStatus(token);
      });
    return () => {
      alive = false;
    };
  }, [connected, from, to, key, token, ver]);

  if (!connected || result.key !== key) return { events: [], error: null };
  return result;
}

// 구글 허락 화면으로 이동 (허락하면 /w/calendar?google=connected 로 돌아온다)
export async function connectGoogle(token) {
  const { url } = await api('/google/auth-url', { token });
  window.location.assign(url);
}

export async function disconnectGoogle(token) {
  await api('/google', { method: 'DELETE', token });
  await refreshGoogleStatus(token);
}

// { title, date, allDay, endDate | start, end, location, description }
export async function addGoogleEvent(token, event) {
  try {
    const data = await api('/google/events', { method: 'POST', token, body: event });
    return data.event;
  } catch (err) {
    if (err.code === 'google_reconnect') refreshGoogleStatus(token);
    throw err;
  } finally {
    version += 1;
    emit();
  }
}

// 캘린더 화면에서 돌아왔을 때 주소의 ?google=… 결과 → 안내 글
export const CONNECT_RESULT = {
  connected: '구글 캘린더를 연결했어요. 내 구글 일정이 캘린더에 같이 보여요.',
  denied: '구글 연결을 취소했어요.',
  scope: '캘린더 권한 체크가 빠져 있어서 연결하지 않았어요. 다시 연결하고 "캘린더 일정 보기·수정"을 체크해 주세요.',
  expired: '연결 시간이 지났어요. 다시 눌러 주세요.',
  error: '구글 연결 중 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.',
};
