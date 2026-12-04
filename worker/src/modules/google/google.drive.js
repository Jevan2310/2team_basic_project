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

// 빈 구글 문서·시트·슬라이드 만들기 (만든 사람의 내 드라이브 맨 위) → { id, name }
export const createFile = (userId, { name, mimeType }) =>
  callDrive(userId, `${FILES_URL}?fields=id,name`, { method: 'POST', body: JSON.stringify({ name, mimeType }) });

// 파일을 올리면서 구글 문서 형식으로 바꾸기 (워드 → 구글 문서 등). 본문은 multipart/related: 정보(JSON) + 내용
export function uploadAndConvert(userId, { name, mimeType, body, sourceType }) {
  const boundary = `teamtalk${crypto.randomUUID().replace(/-/g, '')}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, mimeType })}\r\n--${boundary}\r\nContent-Type: ${sourceType || 'application/octet-stream'}\r\n\r\n`;
  const blob = new Blob([head, body, `\r\n--${boundary}--`]);
  return callDrive(userId, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    body: blob,
    contentType: `multipart/related; boundary=${boundary}`,
  });
}

// 구글 휴지통으로 (30일 동안 구글에서 되살릴 수 있음)
export const trashFile = (userId, id) => callDrive(userId, fileUrl(id, '?fields=id'), { method: 'PATCH', body: JSON.stringify({ trashed: true }) });

export const renameFile = (userId, id, name) => callDrive(userId, fileUrl(id, '?fields=id'), { method: 'PATCH', body: JSON.stringify({ name }) });

// 공유: 그 사람 구글 계정에 권한 주기. 알림 메일은 보내지 않음 (TeamTalk 안에서 열기 때문) → { id }
export const addPermission = (userId, id, { email, role }) =>
  callDrive(userId, fileUrl(id, '/permissions?sendNotificationEmail=false&fields=id'), {
    method: 'POST',
    body: JSON.stringify({ type: 'user', role, emailAddress: email }),
  });

export const updatePermission = (userId, id, permissionId, role) =>
  callDrive(userId, fileUrl(id, `/permissions/${encodeURIComponent(permissionId)}?fields=id`), { method: 'PATCH', body: JSON.stringify({ role }) });

export const removePermission = (userId, id, permissionId) =>
  callDrive(userId, fileUrl(id, `/permissions/${encodeURIComponent(permissionId)}`), { method: 'DELETE' });

// 오피스 파일로 바꿔 내려받기 (구글 제한 10MB). 응답을 그대로 돌려줌 → 본문을 브라우저로 흘려보냄
export const exportFile = (userId, id, mimeType) =>
  callDrive(userId, fileUrl(id, `/export?mimeType=${encodeURIComponent(mimeType)}`), {}, { raw: true });
