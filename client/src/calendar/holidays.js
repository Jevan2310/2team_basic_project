import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';

// 대한민국 공휴일 (캘린더 빨간 날) — 서버가 구글 공개 공휴일 캘린더(.ics)를 넘겨주고, 여기서 간단히 읽는다
//   구글이 대체공휴일·선거일·임시공휴일도 넣어 주므로 해마다 고칠 필요 없음
//   공휴일과 기념일(어버이날 등)이 섞여 있어서 설명이 "공휴일"로 시작하는 것만
//   useHolidays() → Map('YYYY-MM-DD' → '설날') (못 받으면 빈 Map: 공휴일 없이 달력만 보임)
let loaded = null; // { token, promise } 한 번 받으면 새로고침 전까지 다시 받지 않음 (브라우저도 하루 동안 저장)

// "쉬는 날 삼일절" → "대체공휴일", 나머지는 이름 그대로
const nameOf = (summary) => (summary.startsWith('쉬는 날') ? '대체공휴일' : summary);
const unfold = (text) => text.replace(/\r?\n[ \t]/g, '');
const unescape = (v) => v.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');

export function parseHolidays(text) {
  const out = new Map();
  for (const block of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const date = /\nDTSTART;VALUE=DATE:(\d{4})(\d{2})(\d{2})/.exec(block);
    const summary = /\nSUMMARY[^:\n]*:(.*)/.exec(block);
    const desc = /\nDESCRIPTION[^:\n]*:(.*)/.exec(block);
    if (!date || !summary || !unescape(desc?.[1] ?? '').trim().startsWith('공휴일')) continue;
    const key = `${date[1]}-${date[2]}-${date[3]}`;
    const name = nameOf(unescape(summary[1]).trim());
    out.set(key, out.has(key) ? `${out.get(key)} · ${name}` : name); // 같은 날 두 개면 이어 붙임 (예: 선거일 + 다른 공휴일)
  }
  return out;
}

function load(token) {
  if (loaded?.token === token) return loaded.promise;
  const promise = fetch('/api/google/holidays', { headers: { Authorization: `Bearer ${token}` } })
    .then((res) => (res.ok ? res.text() : ''))
    .then(parseHolidays)
    .catch(() => new Map());
  loaded = { token, promise };
  promise.then((m) => {
    if (m.size === 0 && loaded?.promise === promise) loaded = null; // 실패했으면 다음에 다시 시도
  });
  return promise;
}

export function useHolidays() {
  const { token } = useAuth();
  const [map, setMap] = useState(() => new Map());
  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    load(token).then((m) => alive && setMap(m));
    return () => {
      alive = false;
    };
  }, [token]);
  return map;
}
