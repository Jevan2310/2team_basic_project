import { isOwner } from '../../lib/roles.js';

// ── 봇 지침서 권한 (2026-12-14 결정 — 폴더 권한 창 설정보다 앞서는 고정 규칙) ──
// 1차: 맨 위 "봇 지침" 폴더 (그 아래 전부) → 최종 관리자(owner)만 보기 · 고치기. 관리자도 못 봄
// 2차: 팀 폴더 맨 위의 "_지침서.md" (팀 폴더 = 맨 위 폴더, 이름 = 부서 이름)
//       → 고치기 · 이름 바꾸기 · 옮기기 · 지우기: owner + 그 팀 팀장 / 보기: 그 팀 팀원까지 / 다른 팀은 팀장 · 관리자여도 못 봄
// 3차: 그 아래 폴더의 "_지침서.md" → 고정 규칙 없음 (팀장이 폴더 권한 창에서 정한 대로)
// 등급 숫자는 permissions.js 와 같음: 0 없음 · 1 보기 · 2 편집 · 3 관리

export const GUIDE_ROOT = '봇 지침';
export const GUIDE_FILE = '_지침서.md';

// 맨 위 폴더 (위로 끝까지)
export function topFolderOf(folders, id) {
  let top = folders.get(id);
  for (let cur = top, steps = 0; cur && steps < 1000; cur = folders.get(cur.parentId), steps++) top = cur;
  return top ?? null;
}

// 1차 지침 폴더 안인가
export function inGuideRoot(folders, id) {
  const top = topFolderOf(folders, id);
  return Boolean(top && top.parentId === null && top.name === GUIDE_ROOT);
}

// 1차 폴더 등급: owner 만 관리, 나머지는 아예 없음 (null = 1차 폴더가 아님 → 보통 계산)
export function guideRootRank(user, folders, id) {
  if (!inGuideRoot(folders, id)) return null;
  return isOwner(user) ? 3 : 0;
}

// 2차 팀 지침서인가: 맨 위 폴더(봇 지침 아님) 바로 안의 _지침서.md
export function isTeamGuide(folders, folderId, name) {
  if (name !== GUIDE_FILE) return false;
  const folder = folders.get(folderId);
  return Boolean(folder && folder.parentId === null && folder.name !== GUIDE_ROOT);
}

// 2차 지침서에 이 사람이 가질 수 있는 최대 등급 (폴더 등급과 둘 중 낮은 쪽이 실제 등급)
// 팀 = 폴더 이름 = 부서 이름. 팀장 = 직책 구분(position) 팀장
export function teamGuideCap(user, folder) {
  if (isOwner(user)) return 3;
  if (!user?.department || user.department !== folder.name) return 0;
  return user.position === '팀장' ? 3 : 1;
}

// 파일 하나의 실제 등급: 폴더 등급 + 2차 규칙
export function fileRankWith(user, folders, folderRank, folderId, name) {
  if (!isTeamGuide(folders, folderId, name)) return folderRank;
  return Math.min(folderRank, teamGuideCap(user, folders.get(folderId)));
}

export const TEAM_GUIDE_DENIED = '팀 지침서(_지침서.md)는 그 팀 팀장만 고칠 수 있어요.';
