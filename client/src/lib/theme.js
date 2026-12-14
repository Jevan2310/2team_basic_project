// 화면 테마 (다크 모드, 2026-12-14): 'light' 밝게 · 'dark' 어둡게 · 'system' 컴퓨터 설정 따라가기
// 고른 값은 이 브라우저에만 저장 (localStorage). <html data-theme="light|dark"> 로 걸고, 색은 index.css 의 변수가 바꾼다.
// 첫 화면이 밝게 번쩍이지 않게 index.html 에서도 같은 키로 미리 건다 (키 이름을 바꾸면 거기도 같이)
const KEY = 'tt.theme';
export const THEMES = [
  { value: 'light', label: '밝게' },
  { value: 'dark', label: '어둡게' },
  { value: 'system', label: '시스템 따라가기' },
];

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function getTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.some((t) => t.value === v) ? v : 'light'; // 고른 적 없으면 지금처럼 밝게
  } catch {
    return 'light';
  }
}

// 'system' 이면 지금 컴퓨터 설정을 보고 실제로 쓸 테마(light|dark)를 정해 건다
export function applyTheme(theme = getTheme()) {
  const dark = theme === 'dark' || (theme === 'system' && media?.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function setTheme(theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // 저장이 막힌 브라우저면 이번 화면에만 적용
  }
  applyTheme(theme);
}

// 'system' 을 고른 상태에서 컴퓨터 설정이 바뀌면 바로 따라가고,
// 다른 탭에서 테마를 바꾸면 이 탭도 같이 바뀌게
export function watchTheme() {
  media?.addEventListener('change', () => {
    if (getTheme() === 'system') applyTheme();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) applyTheme();
  });
}
