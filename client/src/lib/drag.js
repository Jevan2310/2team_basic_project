// 드라이브 파일을 끌 때 쓰는 끌기 종류 (드라이브 → 채팅방에 놓으면 공유, 시험판에서는 가운데 칸에 놓으면 열기)
// 데이터: JSON { fileId, folderId, name, ... }
export const DRAG_FILE = 'application/x-drive-file';

// 끌고 있는 것이 무엇인지: 'drive' (드라이브 파일) / 'files' (컴퓨터의 파일) / null
export function dragKindOf(e) {
  const types = [...(e.dataTransfer?.types ?? [])];
  if (types.includes(DRAG_FILE)) return 'drive';
  if (types.includes('Files')) return 'files';
  return null;
}
