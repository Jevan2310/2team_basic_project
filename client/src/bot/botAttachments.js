import { uploadToFolder } from '../lib/drive.js';

// 봇에게 붙인 파일 (챗봇 확장: "드라이브에 저장해줘")
// 파일 내용은 서버·AI 로 보내지 않고 이 탭 메모리에만 둔다. 봇에게는 이름·크기·형식만 간다.
// 사용자가 확인 카드에서 [실행]을 누르면 서버가 { type: 'upload', folderId, attachKey } 를 돌려주고,
// 그 파일을 가진 이 탭이 기존 올리기 API(POST /api/drive/folders/:id/files)로 올린다. 새로 고침하면 사라짐
export const MAX_FILE_MB = 50; // 서버 wrangler.jsonc 의 MAX_FILE_MB 와 같게
export const MAX_FILES = 20;

const held = new Map(); // attachKey → File[]
const uploads = new Map(); // attachKey → Promise<{ files }> (같은 카드가 두 번 그려져도 한 번만 올림)

const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^\w-]/g, '');

// 고른 파일 검사 → 문제가 있으면 안내 글, 없으면 null
export function checkFiles(files) {
  if (files.length > MAX_FILES) return `한 번에 ${MAX_FILES}개까지 붙일 수 있어요.`;
  const big = files.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
  if (big) return `${big.name}: 파일 하나는 ${MAX_FILE_MB}MB까지 저장할 수 있어요.`;
  return null;
}

// 붙인 파일을 맡기고 봇에게 보낼 값 { attachments, attachKey } 를 돌려줌
export function holdFiles(files) {
  if (!files?.length) return { attachments: [], attachKey: null };
  const attachKey = newKey();
  held.set(attachKey, [...files]);
  return { attachKey, attachments: files.map((f) => ({ name: f.name, size: f.size, type: f.type })) };
}

export const hasFiles = (attachKey) => held.has(attachKey) || uploads.has(attachKey);

// 봇이 "올려" 라고 하면: 맡긴 파일을 그 폴더에 올림 (한 번만)
export function uploadHeld(attachKey, folderId, token, onProgress) {
  if (uploads.has(attachKey)) return uploads.get(attachKey);
  const files = held.get(attachKey);
  if (!files) return Promise.reject(new Error('이 탭에 붙인 파일이 없어요. (새로 고침했거나 다른 탭에서 붙였어요) 파일을 다시 붙여 주세요.'));
  held.delete(attachKey);
  const job = uploadToFolder(folderId, files, token, onProgress);
  uploads.set(attachKey, job);
  return job;
}
