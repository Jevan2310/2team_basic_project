import { useCallback, useState } from 'react';
import { MENUS } from './menus.js';
import { companyKey } from '../lib/company.js';

// 왼쪽 아이콘 줄의 "즐겨찾기" (Dock 처럼, 2026-12-16): 사람마다 자주 쓰는 업무 기능을 골라 둔다
// 고를 수 있는 것 = 업무 타일(공지 · 결재 · 공문 · 주간 보고 · 회의실 · 캘린더). 채팅은 사이드바 목록으로 충분해서 뺌
// 고른 값은 이 브라우저에만 저장 (테마와 같은 방식, localStorage · 사람별 키). 다른 기기에서도 같게 하려면 나중에 서버 저장으로
export const FAVORITE_OPTIONS = MENUS.map((m) => ({ key: m.key, label: m.label, icon: m.icon, to: `/w/${m.key}` }));
export const MAX_FAVORITES = 6;
const DEFAULT = ['notice', 'approval', 'calendar'];
const keyOf = (userId) => companyKey(`tt.rail.favorites.${userId}`); // 회사마다 사람 번호가 겹쳐서 (lib/company.js)
const known = (keys) => keys.filter((k, i) => FAVORITE_OPTIONS.some((o) => o.key === k) && keys.indexOf(k) === i).slice(0, MAX_FAVORITES);

function load(userId) {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(userId)));
    return Array.isArray(raw) ? known(raw) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function useRailFavorites(userId) {
  const [keys, setKeys] = useState(() => load(userId));
  const save = useCallback(
    (next) => {
      const clean = known(next);
      setKeys(clean);
      try {
        localStorage.setItem(keyOf(userId), JSON.stringify(clean));
      } catch {
        // 저장 못 해도 이번 화면에서는 바뀐 대로
      }
    },
    [userId],
  );
  const items = keys.map((k) => FAVORITE_OPTIONS.find((o) => o.key === k));
  return { keys, items, save };
}
