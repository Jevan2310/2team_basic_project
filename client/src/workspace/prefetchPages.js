import { prefetch } from '../lib/fetchCache.js';
import { reportPath } from '../reports/reportStore.js';
import { docListPath } from '../documents/docStore.js';
import { approvalListPath } from './approvalApi.js';
import { todayKey, shiftDay } from './demoData.js';

// 업무 메뉴에 마우스를 올리면 그 화면이 처음 받는 주소를 미리 받아 둔다 (fetchCache)
// 주소는 각 화면이 처음 열릴 때 쓰는 것과 글자 하나까지 같아야 함 → 같은 주소 만드는 함수를 씀
//   주간보고: 이번 주 / 공문: 넓은 목록 10개 / 결재: 결재할 문서 10개 / 회의실: 회의실 · 오늘 예약 · 내 회의 60일
const PATHS = {
  report: () => [reportPath('', '')],
  request: () => [docListPath({ limit: 10 })],
  approval: () => [approvalListPath('todo', { offset: 0, limit: 10 })],
  meeting: () => {
    const today = todayKey();
    return ['/meetings/rooms', `/meetings?date=${today}`, `/meetings/mine?from=${today}&to=${shiftDay(today, 60)}`];
  },
};

export function prefetchPage(token, key) {
  for (const path of PATHS[key]?.() ?? []) prefetch(token, path);
}
