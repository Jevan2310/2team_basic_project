// [편집기 시험판 A] 단축키 알아보기
// 한글 입력 상태에서는 e.key 가 바뀐다 (⌘S → 'ㄴ', ⌘\ → '₩'). 그래서 키의 "자리"(e.code, keyCode)로 먼저 본다
const isMod = (e) => (e.ctrlKey || e.metaKey) && !e.altKey;

// ⌘S · Ctrl+S
export const isSaveKey = (e) => isMod(e) && (e.code === 'KeyS' || e.keyCode === 83 || e.key?.toLowerCase() === 's' || e.key === 'ㄴ');

// ⌘\ · Ctrl+\ (Shift 를 같이 누르면 아래로)
export const isSplitKey = (e) => isMod(e) && (e.code === 'Backslash' || e.keyCode === 220 || ['\\', '|', '₩'].includes(e.key));

// 화면에 보여 줄 키 이름: 맥은 ⌘ + Shift + \, 윈도우는 Ctrl + Shift + \ (⇧·⌥ 기호는 알아보기 어려워 글자로)
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform ?? navigator.platform ?? '');
export const MOD = IS_MAC ? '⌘' : 'Ctrl';
export const ALT = IS_MAC ? 'Option' : 'Alt';
export const keys = (...parts) => parts.join(' + ');
export const SPLIT_RIGHT = keys(MOD, '\\');
export const SPLIT_DOWN = keys(MOD, 'Shift', '\\');
export const SAVE = keys(MOD, 'S');

// ── 칸 · 탭 옮기기 (12/09 강사님 피드백: 여러 창이 켜져 있을 때 Tab 처럼 옮겨 다니기) ──
// Ctrl+Tab · ⌘1~9 는 크롬이 브라우저 탭 옮기기로 먼저 가져가서 앱이 받을 수 없음 → Alt(Option) 를 씀
// 맥에서 Option+숫자는 ¡™ 같은 글자가 되므로 e.key 가 아니라 키 자리(e.code)로 본다
const isAlt = (e) => e.altKey && !e.ctrlKey && !e.metaKey;

// Alt + 1~6 → 그 번호 칸 (화면 왼쪽 위부터 1번). 아니면 0
export const paneNumberKey = (e) => {
  const m = isAlt(e) && !e.shiftKey && /^Digit([1-6])$/.exec(e.code ?? '');
  return m ? Number(m[1]) : 0;
};
// Alt + ` → 다음 칸, Alt + Shift + ` → 이전 칸. 아니면 0
export const paneStepKey = (e) => (isAlt(e) && e.code === 'Backquote' ? (e.shiftKey ? -1 : 1) : 0);
// Alt + [ / ] → 같은 칸의 이전 · 다음 탭. 아니면 0
export const tabStepKey = (e) => (isAlt(e) && !e.shiftKey ? (e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0) : 0);

// ? → 단축키 보기 (글자를 쓰는 칸 밖에서만. 칸 안에서는 그냥 ? 가 써져야 하므로)
const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
export const isHelpKey = (e) => (e.key === '?' || (e.shiftKey && e.code === 'Slash')) && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target);

export const PANE_JUMP = keys(ALT, '1~6');
export const PANE_NEXT = keys(ALT, '`');
export const PANE_PREV = keys(ALT, 'Shift', '`');
export const TAB_PREV = keys(ALT, '[');
export const TAB_NEXT = keys(ALT, ']');

// 단축키 보기 창 · 빈 편집 칸 안내가 같이 쓰는 목록 (한 곳에서만 고치게). keys 가 여러 개면 "또는"
export const SHORTCUT_GROUPS = [
  {
    title: '칸 · 탭 옮기기',
    items: [
      { label: '칸 바로 가기 (왼쪽 위부터 1번)', keys: [PANE_JUMP] },
      { label: '다음 칸 · 이전 칸', keys: [PANE_NEXT, PANE_PREV] },
      { label: '같은 칸의 이전 탭 · 다음 탭', keys: [TAB_PREV, TAB_NEXT] },
    ],
  },
  {
    title: '나누기',
    items: [
      { label: '오른쪽에 나란히 열기', keys: [keys(MOD, '클릭')] },
      { label: '오른쪽으로 나누기', keys: [SPLIT_RIGHT] },
      { label: '아래로 나누기', keys: [SPLIT_DOWN] },
    ],
  },
  {
    title: '파일',
    items: [{ label: '저장', keys: [SAVE] }],
  },
  {
    title: '도움말',
    items: [{ label: '단축키 보기 (글 쓰는 칸 밖에서)', keys: ['?'] }],
  },
];
