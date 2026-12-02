// 드라이브 파일을 끌 때 쓰는 끌기 종류 (드라이브 → 채팅방에 놓으면 공유, 시험판에서는 가운데 칸에 놓으면 열기)
// 데이터: JSON { fileId, folderId, name, ... }
export const DRAG_FILE = 'application/x-drive-file';

// 드라이브 폴더를 끌 때 (초안: 메인 화면 드라이브 패널 → 채팅방에 놓으면 폴더 카드). 데이터: JSON { folderId, name }
export const DRAG_FOLDER = 'application/x-drive-folder';

// 끌고 있는 것이 무엇인지: 'drive' (드라이브 파일) / 'folder' (드라이브 폴더) / 'files' (컴퓨터의 파일) / null
export function dragKindOf(e) {
  const types = [...(e.dataTransfer?.types ?? [])];
  if (types.includes(DRAG_FILE)) return 'drive';
  if (types.includes(DRAG_FOLDER)) return 'folder';
  if (types.includes('Files')) return 'files';
  return null;
}
