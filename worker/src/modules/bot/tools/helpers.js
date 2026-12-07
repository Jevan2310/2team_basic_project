import { apiAs } from '../internal.js';

// 확인 카드에 id 대신 이름을 보여 주려고 (요청한 사람 권한으로 확인 — 못 보면 id 그대로)
export async function fileLabel(user, id) {
  try {
    const { file } = await apiAs(user, 'GET', `/drive/files/${id}`);
    return `${file.name} (${file.folderName})`;
  } catch {
    return `파일 #${id}`;
  }
}

export async function folderLabel(user, id) {
  if (id === null || id === undefined) return '맨 위';
  try {
    const { path } = await apiAs(user, 'GET', `/drive/folders/${id}/contents`);
    return path.map((p) => p.name).join('/') || `폴더 #${id}`;
  } catch {
    return `폴더 #${id}`;
  }
}

export async function roomLabel(user, id) {
  try {
    const { room } = await apiAs(user, 'GET', `/rooms/${id}`);
    return room.name;
  } catch {
    return `방 #${id}`;
  }
}

export async function userLabel(user, id) {
  try {
    const { users } = await apiAs(user, 'GET', '/users');
    const u = users.find((x) => x.id === id);
    return u ? `${u.nickname}${u.department ? ` (${u.department})` : ''}` : `사람 #${id}`;
  } catch {
    return `사람 #${id}`;
  }
}

// AI 에게 돌려줄 파일 모양 (작게)
export const fileBrief = (f) => ({ id: f.id, name: f.name, size: f.size, updatedAt: f.updatedAt, folderId: f.folderId, folderName: f.folderName, uploadedBy: f.uploadedBy?.nickname });

export const kindTarget = (kind) => (kind === 'folder' ? 'folders' : 'files');
