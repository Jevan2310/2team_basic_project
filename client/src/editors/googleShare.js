// 구글 문서 공유 방식 (만든 사람이 정함, 서버 googleFiles.js 와 같은 값). 관리자는 언제나 편집
export const SHARE_MODES = [
  { value: 'folder', label: '폴더 권한 따름', hint: '폴더에서 보기 권한 → 보기, 편집 권한 → 편집' },
  { value: 'view', label: '모두 보기만', hint: '폴더에서 편집 권한이 있어도 보기만' },
  { value: 'private', label: '나만', hint: '팀원 공유를 거둬요 (직접 추가한 사람은 그대로)' },
];
