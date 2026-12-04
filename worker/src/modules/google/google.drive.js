import { googleError, reconnectError } from './google.oauth.js';
import { accessTokenFor, forgetAccessToken } from './google.store.js';

// 구글 드라이브 API (REST). 범위는 drive.file — "TeamTalk 이 만든 파일만" 만질 수 있다 (사용자의 다른 구글 파일은 못 봄)
// 문서: https://developers.google.com/drive/api/reference/rest/v3

const FILES_URL = 'https://www.googleapis.com/drive/v3/files';

// 구글 API 호출. 401(출입증 만료)이면 새로 받아 한 번 더. raw: 응답을 읽지 않고 그대로 (내려받기)
async function callDrive(userId, url, init = {}, { raw = false, retried = false } = {}) {
  const token = await accessTokenFor(userId);
  let res;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': init.contentType ?? 'application/json' } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw googleError(502, '구글 드라이브에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'google_unreachable');
  }
  if (res.status === 401 && !retried) {
    forgetAccessToken(userId);
    return callDrive(userId, url, init, { raw, retried: true });
  }
  if (raw && res.ok) return res;
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (res.ok) return data;

  const reason = data.error?.errors?.[0]?.reason ?? '';
  if (res.status === 404) throw googleError(410, '구글 드라이브에서 이 문서를 찾을 수 없어요 (만든 사람이 구글에서 지웠을 수 있어요).', 'google_file_gone');
  if (res.status === 403 && /rateLimit|RateLimit/.test(reason)) {
    throw googleError(429, '구글 드라이브 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.', 'google_rate_limit');
  }
  if (res.status === 403 && reason === 'exportSizeLimitExceeded') {
    throw googleError(413, '문서가 너무 커서 구글이 파일로 바꿔 주지 않아요. 구글에서 직접 내려받아 주세요.', 'google_export_too_large');
  }
  if (res.status === 400 && reason === 'invalidSharingRequest') {
    throw googleError(400, '구글이 이 계정으로 공유를 거절했어요. 구글 계정 주소를 확인해 주세요.', 'google_share_rejected');
  }
  // 401 두 번 / 403 권한 부족: 허락 화면에서 드라이브 권한을 뺐거나, 나중에 구글 계정에서 허락을 취소한 경우
  if (res.status === 401 || res.status === 403) throw reconnectError();
  throw googleError(502, '구글 드라이브가 요청을 처리하지 못했어요.', 'google_failed');
}

const fileUrl = (id, suffix = '') => `${FILES_URL}/${encodeURIComponent(id)}${suffix}`;

// ── 내 드라이브의 "TeamTalk" 폴더 ── TeamTalk 에서 만든 구글 문서는 모두 여기에 모은다 (사람마다 자기 드라이브에)
// drive.file 범위라 목록을 물으면 TeamTalk 이 만든 것만 보인다 → 예전에 만든 폴더가 있으면 그것을, 없으면(지웠으면) 새로
const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const TEAMTALK_FOLDER = 'TeamTalk';
const folderCache = new Map(); // userId → 폴더 id (같은 요청 안에서만 다시 씀 — 구글에서 폴더를 지웠을 수 있어서 요청마다 다시 찾음)

export async function teamTalkFolder(userId) {
  const q = `name = '${TEAMTALK_FOLDER}' and mimeType = '${FOLDER_MIME}' and 'root' in parents and trashed = false`;
  const found = await callDrive(userId, `${FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&spaces=drive`);
  const id = found.files?.[0]?.id ?? (await callDrive(userId, `${FILES_URL}?fields=id`, { method: 'POST', body: JSON.stringify({ name: TEAMTALK_FOLDER, mimeType: FOLDER_MIME }) })).id;
  folderCache.set(userId, id);
  return id;
}

// 폴더를 구글에서 지웠으면(휴지통 포함) 기억한 id 를 버리고 한 번 더 (새 폴더를 만들어 넣음)
async function inFolder(userId, work) {
  try {
    return await work(await teamTalkFolder(userId));
  } catch (err) {
    if (err.code !== 'google_file_gone' && err.status !== 400) throw err;
    if (!folderCache.delete(userId)) throw err;
    return work(await teamTalkFolder(userId));
  }
}

// TeamTalk 이 만든 파일 전부의 상태 (drive.file 범위라 TeamTalk 것만 보임) → Map(구글 id → { trashed })
// 구글에서 휴지통에 넣었거나(폴더째 포함) 영구 삭제했는지 알아내려고 (없으면 영구 삭제된 것)
export async function listAppFiles(userId) {
  const q = encodeURIComponent(`mimeType != '${FOLDER_MIME}'`);
  const out = new Map();
  let pageToken = '';
  for (let page = 0; page < 5; page += 1) {
    const data = await callDrive(userId, `${FILES_URL}?q=${q}&fields=nextPageToken,files(id,trashed)&pageSize=1000&spaces=drive${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`);
    for (const f of data.files ?? []) out.set(f.id, { trashed: Boolean(f.trashed) });
    if (!data.nextPageToken) return out;
    pageToken = data.nextPageToken;
  }
  throw googleError(502, '구글 파일이 너무 많아서 한 번에 확인하지 못했어요.', 'google_too_many');
}

// 빈 구글 문서·시트·슬라이드 만들기 (만든 사람 드라이브의 TeamTalk 폴더) → { id, name }
export const createFile = (userId, { name, mimeType }) =>
  inFolder(userId, (folderId) =>
    callDrive(userId, `${FILES_URL}?fields=id,name`, { method: 'POST', body: JSON.stringify({ name, mimeType, parents: [folderId] }) }),
  );

// 파일을 올리면서 구글 문서 형식으로 바꾸기 (워드 → 구글 문서 등). 본문은 multipart/related: 정보(JSON) + 내용
export const uploadAndConvert = (userId, file) => inFolder(userId, (folderId) => uploadInto(userId, folderId, file));

function uploadInto(userId, folderId, { name, mimeType, body, sourceType }) {
  const boundary = `teamtalk${crypto.randomUUID().replace(/-/g, '')}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, mimeType, parents: [folderId] })}\r\n--${boundary}\r\nContent-Type: ${sourceType || 'application/octet-stream'}\r\n\r\n`;
  const blob = new Blob([head, body, `\r\n--${boundary}--`]);
  return callDrive(userId, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    body: blob,
    contentType: `multipart/related; boundary=${boundary}`,
  });
}

// 구글 휴지통으로 넣기·꺼내기 (휴지통에서는 30일 뒤 구글이 지움)
export const setTrashed = (userId, id, trashed) =>
  callDrive(userId, fileUrl(id, '?fields=id'), { method: 'PATCH', body: JSON.stringify({ trashed }) });
export const trashFile = (userId, id) => setTrashed(userId, id, true);

// 영구 삭제 (휴지통을 거치지 않음, 되돌릴 수 없음)
export const deleteFile = (userId, id) => callDrive(userId, fileUrl(id), { method: 'DELETE' });

export const renameFile = (userId, id, name) => callDrive(userId, fileUrl(id, '?fields=id'), { method: 'PATCH', body: JSON.stringify({ name }) });

// 공유: 그 사람 구글 계정에 권한 주기 → { id }
// 알림 메일: 팀원 자동 공유는 보내지 않음 (TeamTalk 안에서 열기 때문), "공유 관리"에서 직접 추가할 때는 고를 수 있음
export const addPermission = (userId, id, { email, role, notify = false }) =>
  callDrive(userId, fileUrl(id, `/permissions?sendNotificationEmail=${notify ? 'true' : 'false'}&fields=id`), {
    method: 'POST',
    body: JSON.stringify({ type: 'user', role, emailAddress: email }),
  });

// 이 문서의 구글 공유 목록 (주인 포함) → [{ id, type, role, emailAddress, displayName }]
export const listPermissions = async (userId, id) =>
  (await callDrive(userId, fileUrl(id, '/permissions?fields=permissions(id,type,role,emailAddress,displayName)&pageSize=100'))).permissions ?? [];

// 공유가 구글에 아직 있는지 (만든 사람이 구글 화면에서 직접 뺐을 수 있음) → { id, role }
export const getPermission = (userId, id, permissionId) =>
  callDrive(userId, fileUrl(id, `/permissions/${encodeURIComponent(permissionId)}?fields=id,role`));

// 일반 액세스 "링크가 있는 모든 사용자" (검색에는 안 나오게) → { id }
export const addLinkPermission = (userId, id, role) =>
  callDrive(userId, fileUrl(id, '/permissions?fields=id'), { method: 'POST', body: JSON.stringify({ type: 'anyone', role, allowFileDiscovery: false }) });

export const updatePermission = (userId, id, permissionId, role) =>
  callDrive(userId, fileUrl(id, `/permissions/${encodeURIComponent(permissionId)}?fields=id`), { method: 'PATCH', body: JSON.stringify({ role }) });

export const removePermission = (userId, id, permissionId) =>
  callDrive(userId, fileUrl(id, `/permissions/${encodeURIComponent(permissionId)}`), { method: 'DELETE' });

// 오피스 파일로 바꿔 내려받기 (구글 제한 10MB). 응답을 그대로 돌려줌 → 본문을 브라우저로 흘려보냄
export const exportFile = (userId, id, mimeType) =>
  callDrive(userId, fileUrl(id, `/export?mimeType=${encodeURIComponent(mimeType)}`), {}, { raw: true });
