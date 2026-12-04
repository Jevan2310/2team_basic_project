import { pool, batch } from '../../lib/db.js';
import { DriveError } from './errors.js';
import { GOOGLE_KINDS, GOOGLE_PREFIX, isGoogleStored } from './googleKinds.js';
import { assertCanUpload, cleanFileName, findFile, loadContext, storage, visibleRank } from './drive.service.js';
import { rankOf } from './permissions.js';
import { googleError, hasScope, isConfigured, DRIVE_SCOPE } from '../google/google.oauth.js';
import { getAccount } from '../google/google.store.js';
import * as gdrive from '../google/google.drive.js';

// 구글 문서 파일: 드라이브 "새 파일"에서 구글 문서·시트·슬라이드를 만들고, 편집기 탭 안에 구글 편집 화면을 띄운다.
//
// - 파일은 만든 사람의 구글 드라이브 "TeamTalk" 폴더에 생긴다 (범위 drive.file: TeamTalk 이 만든 파일만 만질 수 있음)
// - TeamTalk 드라이브에는 이름·폴더만 (files 표, stored_name = 'google:<구글 id>') → 폴더 권한·휴지통·활동 기록은 보통 파일과 같음
// - 공유: 누가 열 때 그 사람의 TeamTalk 권한과 문서의 공유 방식을 보고, 만든 사람의 구글 연결로 그 사람 구글 계정에 권한을 준다
//     공유 방식(만든 사람이 정함): 폴더 권한 따름(보기 → 뷰어, 편집·관리 → 편집자) / 보기만(모두 뷰어) / 나만(아무도)
//     관리자는 공유 방식과 상관없이 언제나 편집자. 어떤 방식이든 TeamTalk 폴더를 못 보는 사람에게는 공유하지 않음
//   폴더 권한·공유 방식이 바뀌거나 휴지통에 가면 syncGoogleShares 가 준 권한을 거두거나 바꾼다
//   보기만·나만은 링크 공유·직접 추가 같은 "그 밖의" 구글 공유에도 적용 (enforceMode)
// - 영구 삭제해도 만든 사람의 구글 드라이브에는 남는다 (실수로 지운 문서를 살릴 수 있게)

export const SHARE_MODES = ['folder', 'view', 'private'];

// 이 사람에게 줄 구글 권한: 'writer' | 'reader' | null(공유 안 함)
function roleFor({ isAdmin, rank, mode }) {
  if (!rank) return null; // TeamTalk 에서 못 보는 사람 (휴지통 포함)
  if (isAdmin) return 'writer'; // 관리자는 언제나
  if (mode === 'private') return null;
  if (mode === 'view') return 'reader';
  return rank >= rankOf('edit') ? 'writer' : 'reader';
}
const MAX_GOOGLE_CALLS = 20; // 한 번에 구글에 보내는 요청 수 (Workers 무료: 요청 하나에 바깥 요청 50개까지)

const notConfigured = () =>
  googleError(503, '구글 문서는 지금 이용할 수 없어요 (관리자가 구글 연동 설정을 해야 해요).', 'google_not_configured');
const connectNeeded = (message) => googleError(409, message, 'google_connect_needed');

export const editUrl = (kind, googleId, email) =>
  `https://docs.google.com/${GOOGLE_KINDS[kind].path}/d/${encodeURIComponent(googleId)}/edit${email ? `?authuser=${encodeURIComponent(email)}` : ''}`;

async function googleRow(fileId) {
  const [[row]] = await pool.query(
    `SELECT g.google_id AS googleId, g.kind, g.owner_id AS ownerId, g.share_mode AS shareMode, u.nickname AS ownerName
       FROM google_files g LEFT JOIN users u ON u.id = g.owner_id WHERE g.file_id = ?`,
    [fileId],
  );
  return row ?? null;
}

// 만든 사람의 구글 연결로 부르다가 연결이 끊겼으면 알아들을 수 있는 말로
async function asOwner(g, work) {
  if (!g.ownerId) throw googleError(409, '이 문서를 만든 사람이 TeamTalk 에 없어서 공유를 바꿀 수 없어요.', 'google_owner_gone');
  try {
    return await work(g.ownerId);
  } catch (err) {
    if (err.code === 'google_reconnect' || err.code === 'google_not_connected') {
      throw googleError(409, `이 문서를 만든 ${g.ownerName ?? '사람'}님의 구글 연결이 끊겨서 지금은 공유를 받을 수 없어요. ${g.ownerName ?? '만든 사람'}님이 구글 계정을 다시 연결하면 열려요.`, 'google_owner_disconnected');
    }
    throw err;
  }
}

// 구글 쪽 파일을 TeamTalk 폴더에 "구글 문서 파일"로 넣기 (실패하면 구글에 만든 것은 휴지통으로)
async function addToFolder(user, folderId, { googleId, kind, fileName }) {
  const meta = GOOGLE_KINDS[kind];
  try {
    await assertCanUpload(user, folderId); // 구글에서 만드는 사이 폴더가 휴지통에 갔거나 권한이 바뀌었을 수 있음
    const stored = `${GOOGLE_PREFIX}${googleId}`;
    const results = await batch([
      ['INSERT INTO files (folder_id, original_name, stored_name, mime_type, size_bytes, uploaded_by) VALUES (?, ?, ?, ?, 0, ?)', [folderId, fileName, stored, meta.mime, user.id]],
      ['INSERT INTO google_files (file_id, google_id, kind, owner_id) VALUES ((SELECT id FROM files WHERE stored_name = ?), ?, ?, ?)', [stored, googleId, kind, user.id]],
    ]);
    return { id: results[0].meta.last_row_id, name: fileName, size: 0, folderId };
  } catch (err) {
    await gdrive.trashFile(user.id, googleId).catch(() => {}); // 주인 없는 구글 문서가 남지 않게
    throw err;
  }
}

// 내 구글 계정이 드라이브 권한까지 연결돼 있어야 만들 수 있음
async function assertCanMake(user) {
  if (!isConfigured()) throw notConfigured();
  const account = await getAccount(user.id);
  if (!account) throw connectNeeded('구글 문서를 만들려면 먼저 구글 계정을 연결해 주세요.');
  if (!hasScope(account.scope, DRIVE_SCOPE)) throw connectNeeded('구글 계정을 다시 연결하면서 "Google Drive 파일" 권한에 체크해 주세요.');
}

// ── 만들기 ── POST /api/drive/folders/:id/google { kind, name } → { id, name, size, folderId }
export async function createGoogleFile(user, folderId, { kind, name }) {
  if (!isConfigured()) throw notConfigured();
  const meta = GOOGLE_KINDS[kind];
  if (!meta) throw new DriveError(400, '구글 문서·시트·슬라이드 중에서 골라 주세요.');
  await assertCanUpload(user, folderId);
  const base = cleanFileName(String(name ?? '').replace(/\.(gdoc|gsheet|gslides)$/i, ''));
  const fileName = cleanFileName(`${base}.${meta.ext}`);
  await assertCanMake(user);
  const created = await gdrive.createFile(user.id, { name: base, mimeType: meta.mime });
  return addToFolder(user, folderId, { googleId: created.id, kind, fileName });
}

// ── 오피스 파일 → 구글 사본 ── POST /api/drive/files/:id/to-google → { file }
// 워드·엑셀·PPT(·CSV)를 구글 문서·시트·슬라이드로 바꾼 "사본"을 같은 폴더에 만든다 (원본은 그대로)
// → 편집기에서 보기만 되던 워드·PPT 도 구글 화면에서 여러 명이 같이 고칠 수 있음
const CONVERTIBLE = {
  docx: 'document',
  xlsx: 'spreadsheet',
  csv: 'spreadsheet',
  pptx: 'presentation',
};
const MAX_CONVERT_MB = 20; // 구글 변환이 잘 되는 크기 + Worker 메모리 여유

export const convertibleKind = (name) => CONVERTIBLE[/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''] ?? null;

// 같은 폴더에 같은 이름이 있으면 "이름 (2).gdoc" 처럼 (같은 파일을 두 번 바꿔도 구분되게)
async function freeName(folderId, base, ext) {
  const [rows] = await pool.query('SELECT original_name AS name FROM files WHERE folder_id = ? AND deleted_at IS NULL', [folderId]);
  const taken = new Set(rows.map((r) => r.name.toLowerCase()));
  for (let i = 1; i < 100; i += 1) {
    const name = cleanFileName(i === 1 ? `${base}.${ext}` : `${base} (${i}).${ext}`);
    if (!taken.has(name.toLowerCase())) return name;
  }
  return cleanFileName(`${base} ${Date.now()}.${ext}`);
}

export async function convertToGoogle(user, fileId) {
  const file = await findFile(user, fileId, 'view'); // 볼 수 있으면 사본을 만들 수 있음 (넣을 폴더 편집 권한은 아래에서)
  const kind = convertibleKind(file.name);
  if (!kind || isGoogleStored(file.storedName)) throw new DriveError(400, '워드·엑셀·PPT·CSV 파일만 구글 문서로 바꿀 수 있어요.');
  await assertCanUpload(user, file.folderId);
  await assertCanMake(user);
  if (file.size > MAX_CONVERT_MB * 1024 * 1024) throw new DriveError(413, `${MAX_CONVERT_MB}MB 넘는 파일은 구글 문서로 바꿀 수 없어요.`);

  const obj = await storage().get(file.storedName);
  if (!obj) throw new DriveError(404, '파일 내용이 서버에 없어요. 관리자에게 알려 주세요.');
  const base = file.name.replace(/\.[^.]+$/, '');
  const meta = GOOGLE_KINDS[kind];
  const created = await gdrive.uploadAndConvert(user.id, { name: base, mimeType: meta.mime, body: await obj.arrayBuffer(), sourceType: obj.httpMetadata?.contentType || file.mimeType });
  return addToFolder(user, file.folderId, { googleId: created.id, kind, fileName: await freeName(file.folderId, base, meta.ext) });
}

// ── 열기 ── POST /api/drive/files/:id/google → { url, kind, email, role, owner, mode, canManage }
// 열 때마다 그 사람 권한·공유 방식에 맞게 구글 공유를 맞춘다 (새 팀원·권한 올림은 여기서 자동으로 해결)
// 이미 준 공유도 구글에 실제로 남아 있는지 확인 (만든 사람이 구글 화면에서 직접 뺐으면 다시 줌)
export async function openGoogleFile(user, fileId) {
  if (!isConfigured()) throw notConfigured();
  const file = await findFile(user, fileId, 'view');
  if (!isGoogleStored(file.storedName)) throw new DriveError(400, '구글 문서 파일이 아니에요.');
  const g = await googleRow(fileId);
  if (!g) throw new DriveError(404, '구글 문서 정보를 찾을 수 없어요.');
  const isOwner = g.ownerId === user.id;
  const base = { kind: g.kind, owner: g.ownerName ?? null, mode: g.shareMode, canManage: isOwner };

  const want = isOwner ? 'owner' : roleFor({ isAdmin: user.role === 'admin', rank: file.rank, mode: g.shareMode });
  if (!want) throw new DriveError(403, `${g.ownerName ?? '만든 사람'}님이 이 문서를 "나만 보기"로 해 두었어요.`);

  // 보기만·나만 문서는 열 때마다 구글 쪽 공유도 방식대로 (구글 화면에서 직접 넓혔을 수 있음). 실패해도 열기는 계속
  if (g.shareMode !== 'folder') await enforceMode(g, fileId).catch((err) => console.error('[google enforce]', fileId, err.code ?? err.message));

  const account = await getAccount(user.id);
  if (!account?.email) throw connectNeeded('구글 문서를 열려면 내 구글 계정을 연결해 주세요. 연결한 계정에 이 문서가 공유돼요.');
  const result = { ...base, url: editUrl(g.kind, g.googleId, account.email), email: account.email };
  if (isOwner) return { ...result, role: 'owner' };
  // 만든 사람과 같은 구글 계정을 연결한 경우 (한 사람이 TeamTalk 계정 두 개) → 이미 주인이라 공유할 것 없음
  const owner = g.ownerId ? await getAccount(g.ownerId) : null;
  if (owner?.email && owner.email === account.email) return { ...result, role: 'owner' };

  const [[share]] = await pool.query(
    'SELECT google_email AS email, permission_id AS permissionId, role FROM google_file_shares WHERE file_id = ? AND user_id = ?',
    [fileId, user.id],
  );
  const permissionId = await asOwner(g, async (ownerId) => {
    if (share && share.email === account.email) {
      const now = await gdrive.getPermission(ownerId, g.googleId, share.permissionId).catch((err) => {
        if (err.code === 'google_file_gone') return null; // 구글에서 공유가 빠짐 (또는 문서가 지워짐 → 아래 addPermission 이 알려 줌)
        throw err;
      });
      if (now?.role === want) return share.permissionId;
      if (now) {
        await gdrive.updatePermission(ownerId, g.googleId, share.permissionId, want);
        return share.permissionId;
      }
    } else if (share) {
      // 그 사람이 다른 구글 계정으로 바꿔 연결함 → 예전 계정 권한은 거둠
      await gdrive.removePermission(ownerId, g.googleId, share.permissionId).catch(() => {});
    }
    return (await gdrive.addPermission(ownerId, g.googleId, { email: account.email, role: want })).id;
  });
  await pool.query(
    `INSERT INTO google_file_shares (file_id, user_id, google_email, permission_id, role) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (file_id, user_id) DO UPDATE SET google_email = excluded.google_email, permission_id = excluded.permission_id, role = excluded.role`,
    [fileId, user.id, account.email, permissionId, want],
  );
  return { ...result, role: want };
}

// ── 공유 방식 바꾸기 ── PATCH /api/drive/files/:id/google { mode } → { mode }  (만든 사람만)
// 바꾸면 이미 준 공유도 바로 맞춤 (나만 → 모두 거둠, 보기만 → 편집자를 뷰어로). 관리자는 그대로 편집자
export async function setShareMode(user, fileId, mode) {
  if (!SHARE_MODES.includes(mode)) throw new DriveError(400, '공유 방식은 폴더 권한 따름·보기만·나만 중 하나예요.');
  const file = await findFile(user, fileId, 'view');
  if (!isGoogleStored(file.storedName)) throw new DriveError(400, '구글 문서 파일이 아니에요.');
  const g = await googleRow(fileId);
  if (!g) throw new DriveError(404, '구글 문서 정보를 찾을 수 없어요.');
  if (g.ownerId !== user.id) throw new DriveError(403, '공유 방식은 이 문서를 만든 사람만 바꿀 수 있어요.');
  await pool.query('UPDATE google_files SET share_mode = ? WHERE file_id = ?', [mode, fileId]);
  await syncGoogleShares(fileId); // 팀원 자동 공유
  await enforceMode({ ...g, shareMode: mode }, fileId); // 링크 공유·직접 추가 등 그 밖의 공유
  return { mode };
}

// ── 공유 관리 (만든 사람만) ── 구글 공유 목록 보기 · 직접 추가(외부 사람 등) · 직접 추가한 것 바꾸기/빼기
// 종류: owner 주인 / teamtalk TeamTalk 이 권한대로 자동 관리(여기서 못 바꿈 → 공유 방식으로) / direct 직접 추가
const DIRECT_ROLES = ['reader', 'commenter', 'writer'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function ownedGoogleFile(user, fileId) {
  if (!isConfigured()) throw notConfigured();
  const file = await findFile(user, fileId, 'view');
  if (!isGoogleStored(file.storedName)) throw new DriveError(400, '구글 문서 파일이 아니에요.');
  const g = await googleRow(fileId);
  if (!g) throw new DriveError(404, '구글 문서 정보를 찾을 수 없어요.');
  if (g.ownerId !== user.id) throw new DriveError(403, '공유 관리는 이 문서를 만든 사람만 할 수 있어요.');
  return g;
}

// TeamTalk 이 자동으로 준 공유 (permission id → { email, nickname, isAdmin })
async function managedShares(fileId) {
  const [rows] = await pool.query(
    `SELECT s.permission_id AS permissionId, s.google_email AS email, u.nickname, u.role FROM google_file_shares s JOIN users u ON u.id = s.user_id WHERE s.file_id = ?`,
    [fileId],
  );
  return new Map(rows.map((r) => [r.permissionId, { ...r, isAdmin: r.role === 'admin' }]));
}

// ── 공유 방식을 문서의 "모든" 구글 공유에 적용 ── (팀원 자동 공유는 syncGoogleShares 가, 그 밖은 여기서)
// 나만: 주인·관리자 말고 전부 거둠 (링크 공유·직접 추가 포함) / 보기만: 관리자 말고 전부 뷰어로 / 폴더 권한 따름: 그 밖 공유는 그대로
// 구글 화면에서 직접 공유를 넓혀도, 방식을 바꿀 때·공유 관리 창을 열 때·누가 열 때 다시 맞춘다
async function enforceMode(g, fileId) {
  if (g.shareMode === 'folder') return;
  const [perms, managed] = await Promise.all([asOwner(g, (ownerId) => gdrive.listPermissions(ownerId, g.googleId)), managedShares(fileId)]);
  for (const p of perms) {
    if (p.role === 'owner' || managed.has(p.id)) continue; // 주인 · 팀원 자동 공유(관리자 포함)는 syncGoogleShares 가 맞춤
    try {
      if (g.shareMode === 'private') await gdrive.removePermission(g.ownerId, g.googleId, p.id);
      else if (p.role !== 'reader') await gdrive.updatePermission(g.ownerId, g.googleId, p.id, 'reader');
    } catch (err) {
      if (err.code !== 'google_file_gone') throw err; // 그 사이 이미 빠진 공유면 넘어감
    }
  }
}

// GET /files/:id/google/shares → { mode, shares: [{ id, kind, role, email, name, teamtalkName }] }
export async function listShares(user, fileId) {
  const g = await ownedGoogleFile(user, fileId);
  await enforceMode(g, fileId); // 구글 화면에서 직접 넓힌 공유가 있으면 먼저 방식대로
  const [perms, managed] = await Promise.all([asOwner(g, (ownerId) => gdrive.listPermissions(ownerId, g.googleId)), managedShares(fileId)]);
  const order = { owner: 0, teamtalk: 1, direct: 2 };
  const shares = perms
    .map((p) => {
      const m = managed.get(p.id);
      const kind = p.role === 'owner' ? 'owner' : m ? 'teamtalk' : 'direct';
      return {
        id: p.id,
        kind,
        type: p.type, // user / group / domain / anyone(링크가 있는 모든 사람)
        role: p.role,
        email: p.emailAddress ?? null,
        name: p.displayName ?? null,
        teamtalkName: m?.nickname ?? null,
      };
    })
    .sort((a, b) => order[a.kind] - order[b.kind] || String(a.email ?? '').localeCompare(String(b.email ?? '')));
  return { mode: g.shareMode, shares };
}

// POST /files/:id/google/shares { email, role, notify } → { id }
// TeamTalk 팀원(구글 계정을 연결한 사람)은 여기서 추가하지 않음 → 권한·공유 방식대로 자동이라 섞이면 헷갈림
export async function addShare(user, fileId, { email, role, notify }) {
  const g = await ownedGoogleFile(user, fileId);
  const clean = String(email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(clean) || clean.length > 254) throw new DriveError(400, '이메일 주소를 확인해 주세요.');
  if (!DIRECT_ROLES.includes(role)) throw new DriveError(400, '권한은 보기·댓글·편집 중 하나예요.');
  if (g.shareMode === 'private') throw new DriveError(409, '지금 공유 방식이 "나만"이라 다른 사람을 추가할 수 없어요. 공유 방식을 먼저 바꿔 주세요.');
  if (g.shareMode === 'view' && role !== 'reader') throw new DriveError(409, '지금 공유 방식이 "모두 보기만"이라 보기 권한으로만 추가할 수 있어요.');
  const [[member]] = await pool.query(
    'SELECT u.nickname FROM google_accounts a JOIN users u ON u.id = a.user_id WHERE lower(a.google_email) = ?',
    [clean],
  );
  if (member) throw new DriveError(409, `${member.nickname}님은 TeamTalk 팀원이라 폴더 권한·공유 방식대로 자동 공유돼요. 여기서는 팀 밖 사람을 추가해 주세요.`);
  const created = await asOwner(g, (ownerId) => gdrive.addPermission(ownerId, g.googleId, { email: clean, role, notify: Boolean(notify) }));
  return { id: created.id };
}

// PATCH /files/:id/google/shares/:permissionId { role } · DELETE  — 직접 추가한 공유만
async function assertDirect(g, fileId, permissionId) {
  const perms = await asOwner(g, (ownerId) => gdrive.listPermissions(ownerId, g.googleId));
  const p = perms.find((x) => x.id === permissionId);
  if (!p) throw new DriveError(404, '그 공유를 찾을 수 없어요. 이미 빠졌을 수 있어요.');
  if (p.role === 'owner') throw new DriveError(400, '주인은 바꿀 수 없어요.');
  if ((await managedShares(fileId)).has(permissionId)) throw new DriveError(400, '팀원 공유는 TeamTalk 이 자동으로 관리해요. 위의 공유 방식으로 바꿔 주세요.');
}

export async function updateShare(user, fileId, permissionId, { role }) {
  const g = await ownedGoogleFile(user, fileId);
  if (!DIRECT_ROLES.includes(role)) throw new DriveError(400, '권한은 보기·댓글·편집 중 하나예요.');
  if (g.shareMode === 'view' && role !== 'reader') throw new DriveError(409, '지금 공유 방식이 "모두 보기만"이라 보기 권한만 줄 수 있어요.');
  await assertDirect(g, fileId, permissionId);
  await asOwner(g, (ownerId) => gdrive.updatePermission(ownerId, g.googleId, permissionId, role));
  return { ok: true };
}

export async function removeShare(user, fileId, permissionId) {
  const g = await ownedGoogleFile(user, fileId);
  await assertDirect(g, fileId, permissionId);
  await asOwner(g, (ownerId) => gdrive.removePermission(ownerId, g.googleId, permissionId));
  return { ok: true };
}

// ── 공유 맞추기 ── 폴더 권한·옮기기·휴지통 뒤에 (응답 뒤 waitUntil 로), 공유 방식을 바꾼 뒤에 (그 파일만)
// 준 공유마다 지금 권한·공유 방식으로 다시 계산: 줄 게 없어졌으면 거두고, 등급이 바뀌었으면 고침
// (늘어난 권한은 그 사람이 열 때 openGoogleFile 이 맞춤)
export async function syncGoogleShares(onlyFileId = null) {
  if (!isConfigured()) return;
  const [shares] = await pool.query(
    `SELECT s.file_id AS fileId, s.user_id AS userId, s.permission_id AS permissionId, s.role,
            g.google_id AS googleId, g.owner_id AS ownerId, g.share_mode AS shareMode, f.folder_id AS folderId, f.deleted_at AS deletedAt,
            u.role AS userRole, u.department
       FROM google_file_shares s
       JOIN google_files g ON g.file_id = s.file_id
       JOIN files f ON f.id = s.file_id
       JOIN users u ON u.id = s.user_id
      ${onlyFileId ? 'WHERE s.file_id = ?' : ''}`,
    onlyFileId ? [onlyFileId] : [],
  );
  if (!shares.length) return;
  const ctx = await loadContext();
  let calls = 0;
  for (const s of shares) {
    const rank = s.deletedAt ? 0 : visibleRank({ id: s.userId, role: s.userRole, department: s.department }, s.folderId, ctx);
    const want = roleFor({ isAdmin: s.userRole === 'admin', rank, mode: s.shareMode });
    if (want === s.role || !s.ownerId) continue;
    if (calls >= MAX_GOOGLE_CALLS) break; // 나머지는 다음 변경 때
    calls += 1;
    try {
      if (want) {
        await gdrive.updatePermission(s.ownerId, s.googleId, s.permissionId, want);
        await pool.query('UPDATE google_file_shares SET role = ? WHERE file_id = ? AND user_id = ?', [want, s.fileId, s.userId]);
      } else {
        await gdrive.removePermission(s.ownerId, s.googleId, s.permissionId).catch((err) => {
          if (err.code !== 'google_file_gone') throw err; // 구글에서 이미 없어진 공유·문서면 우리 기록만 지움
        });
        await pool.query('DELETE FROM google_file_shares WHERE file_id = ? AND user_id = ?', [s.fileId, s.userId]);
      }
    } catch (err) {
      console.error('[google share sync]', s.fileId, s.userId, err.code ?? err.message);
    }
  }
}

// 이름을 바꾸면 구글 쪽 이름도 (실패해도 TeamTalk 이름은 바뀐 채로)
export async function renameInGoogle(fileId, name) {
  const g = await googleRow(fileId);
  if (!g?.ownerId) return;
  const base = name.replace(/\.(gdoc|gsheet|gslides)$/i, '');
  await gdrive.renameFile(g.ownerId, g.googleId, base).catch((err) => console.error('[google rename]', fileId, err.code ?? err.message));
}

// 내려받기: 구글 문서 → 오피스 파일(docx·xlsx·pptx)로 바꿔 그대로 흘려보냄 (만든 사람의 구글 연결로)
// "나만" 문서는 만든 사람·관리자만 받을 수 있음 (공유받지 못한 사람이 내려받기로 내용을 보는 일이 없게)
export async function exportGoogleFile(user, file) {
  if (!isConfigured()) throw notConfigured();
  const g = await googleRow(file.id);
  if (!g) throw new DriveError(404, '구글 문서 정보를 찾을 수 없어요.');
  if (g.ownerId !== user.id && !roleFor({ isAdmin: user.role === 'admin', rank: file.rank, mode: g.shareMode })) {
    throw new DriveError(403, `${g.ownerName ?? '만든 사람'}님이 이 문서를 "나만 보기"로 해 두었어요.`);
  }
  const meta = GOOGLE_KINDS[g.kind];
  const res = await asOwner(g, (ownerId) => gdrive.exportFile(ownerId, g.googleId, meta.exportMime));
  const name = `${file.name.replace(/\.(gdoc|gsheet|gslides)$/i, '')}.${meta.exportExt}`;
  return new Response(res.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
