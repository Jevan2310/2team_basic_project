import { createHash } from 'node:crypto';
import path from 'node:path';
import { pool, withLock, batch, NOW } from '../../lib/db.js';
import { getEnv } from '../../env.js';
import { DriveError } from './errors.js';
import { GOOGLE_EXTS, isGoogleStored, stripGoogleExt } from './googleKinds.js';
import { KIND_EXTS, FILE_KINDS } from './fileKinds.js';
import { GUIDE_FILE, inGuideRoot, isTeamGuide, teamGuideCap, fileRankWith, TEAM_GUIDE_DENIED } from './guides.js';
import {
  assertCan,
  assertCanRoot,
  canUseRoot,
  levelName,
  loadPermissions,
  normalizeGrants,
  rankIn,
  rankOf,
  toGrant,
} from './permissions.js';

export { DriveError };
// 파일 내용은 R2 (키 = stored_name, 서버가 정한 무작위 32자). 주소로 바로 열 수 없고 내려받기 서명 주소로만
export const storage = () => getEnv().FILES;

// 폴더 트리를 바꾸는 작업 묶음 표시 (MySQL 판은 GET_LOCK 으로 한 번에 하나씩. D1 은 잠금이 없어 순서대로 실행만 — 사내 규모에선 충분)
const TREE_LOCK = 'drive_tree';

// 받은 사람이 실수로 실행하면 위험한 파일 (Windows 실행·스크립트·바로가기 포함)
const BLOCKED_EXTENSIONS = new Set([
  'exe', 'msi', 'msp', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'msc', 'reg', 'lnk', 'url', 'scf', 'hta',
  'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'jar', 'apk', 'dmg', 'pkg', 'app', 'sh', 'command',
]);

// ── 이름 규칙 ──
// 앞뒤 공백 제거, 1~max자, 경로 문자(/ \)·제어 문자 금지, "." ".." 금지
export function cleanName(name, max) {
  const text = String(name ?? '').trim();
  if (!text) throw new DriveError(400, '이름을 입력해 주세요.');
  if (text.length > max) throw new DriveError(400, `이름은 ${max}자까지예요.`);
  if (/[/\\\u0000-\u001f]/.test(text) || text === '.' || text === '..') {
    throw new DriveError(400, '이름에 / \\ 같은 문자는 쓸 수 없어요.');
  }
  return text;
}

// 파일 이름 검사 (올리기·이름 바꾸기 공통): 확장자가 막힌 종류면 거절
// 끝의 점·공백은 지운다 (Windows 는 "a.exe." 를 "a.exe" 로 저장하므로 우회 방지)
export function cleanFileName(name) {
  const text = cleanName(String(name ?? '').normalize('NFC').replace(/[. ]+$/, ''), 255);
  const ext = path.extname(text).slice(1).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) throw new DriveError(400, `실행 파일(.${ext})은 올리거나 이름을 바꿔 만들 수 없어요.`);
  return text;
}

// 올린 파일의 원래 이름 정리: 경로 문자(/ \)·제어 문자는 _ 로 바꾸고, 비면 "이름 없음" (맥에서는 \ 가 든 이름도 있어서 거절 대신 바꿈)
export function uploadName(original) {
  const replaced = path.basename(String(original ?? '')).replace(/[/\\\u0000-\u001f]/g, '_').trim().slice(0, 255);
  const name = cleanFileName(replaced.replace(/[. ]+$/, '') ? replaced : '이름 없음');
  // .gdoc·.gsheet·.gslides 는 "구글 문서 파일" 표시라서 올린 파일에는 못 씀 (열 때 구글 편집기로 가려고 하므로)
  if (GOOGLE_EXTS.has(path.extname(name).slice(1).toLowerCase())) throw new DriveError(400, '.gdoc·.gsheet·.gslides 이름으로는 올릴 수 없어요. 구글 문서는 "새 파일"에서 만들어 주세요.');
  return name;
}

const cleanFolderName = (name) => cleanName(String(name ?? '').normalize('NFC'), 100);

// ── 폴더 트리 ──
// 폴더 수가 많지 않은 사내 드라이브라 한 번에 다 읽어 메모리에서 계산한다 (트리·경로·휴지통·권한 판단)
async function loadFolders(db = pool) {
  const [rows] = await db.query(
    `SELECT id, parent_id AS parentId, name, inherit_permissions AS inherit, bot_enabled AS botEnabled,
            created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt
       FROM folders`,
  );
  return new Map(rows.map((r) => [r.id, { ...r, inherit: Boolean(r.inherit), botEnabled: Boolean(r.botEnabled) }]));
}

// 폴더 + 권한을 한 번에 (요청 하나에 쿼리 2번)
export async function loadContext(db = pool) {
  const [folders, perms] = await Promise.all([loadFolders(db), loadPermissions(db)]);
  return { folders, perms };
}

// 자기 자신이나 위 폴더 중 하나라도 휴지통에 있으면 숨겨진 폴더
function isHidden(map, id) {
  for (let cur = map.get(id), steps = 0; cur && steps < 1000; cur = map.get(cur.parentId), steps++) {
    if (cur.deletedAt) return true;
  }
  return !map.has(id);
}

// id 가 ancestorId 자신이거나 그 아래에 있나 (폴더를 자기 안으로 옮기는 것 막기)
function isInside(map, id, ancestorId) {
  for (let cur = map.get(id), steps = 0; cur && steps < 1000; cur = map.get(cur.parentId), steps++) {
    if (cur.id === ancestorId) return true;
  }
  return false;
}

// 이 폴더와 그 아래 모든 폴더 [{ id, depth }] (depth 0 = 이 폴더). 이미 본 폴더는 다시 안 봄 → 순환이 있어도 멈춤
function subtree(map, rootId) {
  const list = [{ id: rootId, depth: 0 }];
  const seen = new Set([rootId]);
  for (let i = 0; i < list.length; i++) {
    for (const f of map.values()) {
      if (f.parentId === list[i].id && !seen.has(f.id)) {
        seen.add(f.id);
        list.push({ id: f.id, depth: list[i].depth + 1 });
      }
    }
  }
  return list;
}

const byName = (a, b) => a.name.localeCompare(b.name, 'ko');

// 이 폴더가 (위 폴더째) 휴지통에 들어가 있는지 (구글 → TeamTalk 맞추기 googleFiles.js 에서 씀)
export const folderHidden = (ctx, folderId) => isHidden(ctx.folders, folderId);

// 이 사람에게 보이는 폴더인가: 휴지통 아님 + 보기 이상 권한
const canSee = (user, ctx, id) => !isHidden(ctx.folders, id) && rankIn(user, id, ctx.folders, ctx.perms) > 0;

// 파일 하나의 등급: 폴더 등급 + 2차 팀 지침서 규칙 (guides.js)
const fileRank = (user, ctx, folderId, name) => fileRankWith(user, ctx.folders, rankIn(user, folderId, ctx.folders, ctx.perms), folderId, name);
const DENIED_FILE = { view: '이 파일을 볼 권한이 없어요.', edit: TEAM_GUIDE_DENIED, manage: TEAM_GUIDE_DENIED };
function assertFile(user, ctx, folderId, name, need, notFound = '파일을 찾을 수 없어요.') {
  const rank = fileRank(user, ctx, folderId, name);
  if (rank === 0) throw new DriveError(404, notFound);
  if (rank < rankOf(need)) throw new DriveError(403, isTeamGuide(ctx.folders, folderId, name) ? DENIED_FILE[need] : `이 폴더를 ${need === 'manage' ? '관리' : '바꿀'} 권한이 없어요.`);
  return rank;
}
// 2차 팀 지침서를 새로 만들거나(올리기 · 이름 바꾸기 · 옮기기) 덮을 수 있는지
function assertTeamGuideWrite(user, ctx, folderId, name) {
  if (isTeamGuide(ctx.folders, folderId, name) && teamGuideCap(user, ctx.folders.get(folderId)) < rankOf('edit')) throw new DriveError(403, TEAM_GUIDE_DENIED);
}

// 보이는 폴더인지 확인하고 등급까지 확인 (못 보면 404 — 있는지도 알려 주지 않음)
function requireFolder(user, ctx, id, need) {
  if (!ctx.folders.has(id) || isHidden(ctx.folders, id)) throw new DriveError(404, '폴더를 찾을 수 없어요.');
  return assertCan(user, id, need, ctx.folders, ctx.perms);
}

// 화면에 "부모"로 보여 줄 폴더: 바로 위 폴더를 볼 수 없으면 맨 위에 둔다 (공유받은 폴더)
function shownParent(user, ctx, folder) {
  return folder.parentId !== null && canSee(user, ctx, folder.parentId) ? folder.parentId : null;
}

// 🔒 = 위 폴더 권한을 끊은 폴더. 맨 위 폴더는 이어받을 위 폴더가 없어서 끊어도 차이가 없으니 표시하지 않음
const isLocked = (f) => !f.inherit && f.parentId !== null;

function folderView(user, ctx, f) {
  return {
    id: f.id,
    parentId: shownParent(user, ctx, f),
    name: f.name,
    updatedAt: f.updatedAt,
    locked: isLocked(f), // 🔒 위 폴더 권한을 이어받지 않음
    level: levelName(rankIn(user, f.id, ctx.folders, ctx.perms)), // view / edit / manage
  };
}

// 같은 위치에 같은 이름 폴더가 있으면 안 됨 (휴지통에 있는 건 제외)
function assertNoSibling(map, parentId, name, exceptId = null) {
  for (const f of map.values()) {
    if (f.parentId === parentId && f.id !== exceptId && !f.deletedAt && f.name === name) {
      throw new DriveError(409, '같은 이름의 폴더가 이미 있어요.');
    }
  }
}

// 이 사람에게 보이는 폴더 전체 (화면 왼쪽 트리, 옮길 위치 고르기)
export async function getTree(user) {
  const ctx = await loadContext();
  return {
    canCreateRoot: canUseRoot(user),
    folders: [...ctx.folders.values()]
      .filter((f) => canSee(user, ctx, f.id))
      .sort(byName)
      .map((f) => folderView(user, ctx, f)),
  };
}

// [편집기 시험판 A] 내용의 판: 저장할 때마다 stored_name 이 새로 바뀌므로 그 해시 앞 16자리
// (이름 바꾸기·옮기기는 판이 그대로 → 화면이 "내용이 바뀌었다"고 잘못 알리지 않음)
export const versionOf = (storedName) => createHash('sha256').update(storedName).digest('hex').slice(0, 16);

const FILE_COLUMNS = `
  fi.id, fi.folder_id AS folderId, fi.original_name AS name, fi.mime_type AS mimeType, fi.size_bytes AS size,
  fi.created_at AS createdAt, fi.updated_at AS updatedAt, fi.deleted_at AS deletedAt,
  u.id AS uploaderId, u.nickname AS uploaderName`;

function toFile(row) {
  const { uploaderId, uploaderName, storedName, ...rest } = row;
  return {
    ...rest,
    size: Number(rest.size),
    uploadedBy: uploaderId ? { id: uploaderId, nickname: uploaderName } : null,
    ...(storedName ? { version: versionOf(storedName) } : {}),
  };
}

// 폴더 안 내용: 경로, 하위 폴더, 파일, 내 등급. folderId 가 null 이면 맨 위 (내가 볼 수 있는 가장 위 폴더들)
export async function getContents(user, folderId) {
  const ctx = await loadContext();
  if (folderId === null) {
    const folders = [...ctx.folders.values()]
      .filter((f) => canSee(user, ctx, f.id) && shownParent(user, ctx, f) === null)
      .sort(byName)
      .map((f) => folderView(user, ctx, f));
    return { folder: null, path: [], folders, files: [], myLevel: canUseRoot(user) ? 'manage' : null, canCreateHere: canUseRoot(user) };
  }
  const rank = requireFolder(user, ctx, folderId, 'view');
  const folder = ctx.folders.get(folderId);
  // 위치 표시: 내가 볼 수 있는 위 폴더만 (못 보는 폴더 이름은 드러내지 않음)
  const path = [];
  for (let cur = folder; cur && path.length < 1000; cur = ctx.folders.get(cur.parentId)) {
    if (cur.id !== folderId && !canSee(user, ctx, cur.id)) break;
    path.unshift({ id: cur.id, name: cur.name });
  }
  const folders = [...ctx.folders.values()]
    .filter((f) => f.parentId === folderId && !f.deletedAt && canSee(user, ctx, f.id))
    .sort(byName)
    .map((f) => folderView(user, ctx, f));
  const [rows] = await pool.query(
    `SELECT ${FILE_COLUMNS}, fi.stored_name AS storedName FROM files fi LEFT JOIN users u ON u.id = fi.uploaded_by
      WHERE fi.folder_id = ? AND fi.deleted_at IS NULL ORDER BY fi.original_name`,
    [folderId],
  );
  return {
    folder: { id: folderId, name: folder.name, parentId: shownParent(user, ctx, folder), locked: isLocked(folder) },
    path,
    folders,
    files: rows
      .map((r) => ({ r, fr: fileRank(user, ctx, folderId, r.name) }))
      .filter(({ fr }) => fr > 0)
      .map(({ r, fr }) => ({ ...toFile(r), ...(fr !== rank ? { myLevel: levelName(fr) } : {}) })), // 2차 지침서처럼 폴더보다 낮으면 파일에 따로
    myLevel: levelName(rank),
    canCreateHere: rank >= rankOf('edit'),
  };
}

// 폴더 만들기: 위 폴더에 편집 권한 (맨 위는 관리자). 만든 사람은 새 폴더의 관리자가 된다 (하위 폴더 권한을 직접 정할 수 있게)
export async function createFolder(user, { parentId, name }) {
  const clean = cleanFolderName(name);
  return withLock(TREE_LOCK, async (conn) => {
    const ctx = await loadContext(conn);
    if (parentId === null) assertCanRoot(user);
    else requireFolder(user, ctx, parentId, 'edit');
    assertNoSibling(ctx.folders, parentId, clean);
    const [result] = await conn.query('INSERT INTO folders (parent_id, name, created_by) VALUES (?, ?, ?)', [parentId, clean, user.id]);
    if (!canUseRoot(user)) {
      await conn.query(
        `INSERT OR IGNORE INTO folder_permissions (folder_id, subject_type, user_id, subject_key, level, granted_by)
         VALUES (?, 'user', ?, ?, 'manage', ?)`,
        [result.insertId, user.id, `user:${user.id}`, user.id],
      );
    }
    return { id: result.insertId, parentId, name: clean };
  });
}

// 이름 바꾸기·옮기기: 그 폴더에 편집 권한, 옮길 곳에도 편집 권한 (맨 위로는 관리자). parentId: null = 맨 위로, undefined = 그대로
export async function updateFolder(user, id, { name, parentId }) {
  const nextNameInput = name === undefined ? undefined : cleanFolderName(name);
  return withLock(TREE_LOCK, async (conn) => {
    const ctx = await loadContext(conn);
    requireFolder(user, ctx, id, 'edit');
    const folder = ctx.folders.get(id);
    const nextName = nextNameInput ?? folder.name;
    const nextParent = parentId === undefined ? folder.parentId : parentId;
    if (nextParent !== folder.parentId) {
      if (nextParent === null) assertCanRoot(user);
      else {
        requireFolder(user, ctx, nextParent, 'edit');
        if (isInside(ctx.folders, nextParent, id)) throw new DriveError(400, '폴더를 자기 안으로 옮길 수 없어요.');
      }
    }
    assertNoSibling(ctx.folders, nextParent, nextName, id);
    await conn.query('UPDATE folders SET name = ?, parent_id = ? WHERE id = ?', [nextName, nextParent, id]);
    return { before: { name: folder.name, parentId: folder.parentId }, after: { id, name: nextName, parentId: nextParent } };
  });
}

// 이 폴더(아래 폴더 포함)에 든 구글 문서 파일 → [{ fileId, googleId, ownerId }] (휴지통·복원을 구글에도 맞추려고)
// activeOnly: 파일 자체를 따로 휴지통에 넣은 것은 뺌 (폴더 복원 때 그 파일은 휴지통에 그대로 있어야 해서)
export async function googleFilesUnder(folderId, { activeOnly = false } = {}) {
  const ctx = await loadContext();
  const ids = subtree(ctx.folders, folderId).map((t) => t.id);
  const [rows] = await pool.query(
    `SELECT g.file_id AS fileId, g.google_id AS googleId, g.owner_id AS ownerId, fi.folder_id AS folderId
       FROM google_files g JOIN files fi ON fi.id = g.file_id
      WHERE fi.folder_id IN (?) ${activeOnly ? 'AND fi.deleted_at IS NULL' : ''}`,
    [ids],
  );
  // 복원 때: 따로 휴지통에 넣은 하위 폴더 안의 문서는 빼야 함 (그 폴더는 여전히 휴지통이라 구글에서도 휴지통에 있어야)
  return activeOnly ? rows.filter((r) => !isHidden(ctx.folders, r.folderId)) : rows;
}

// 휴지통으로 (이 폴더만 표시 → 아래 폴더·파일은 같이 숨겨지고, 복원하면 같이 돌아옴): 편집 권한
export async function trashFolder(user, id) {
  return withLock(TREE_LOCK, async (conn) => {
    const ctx = await loadContext(conn);
    requireFolder(user, ctx, id, 'edit');
    await conn.query(`UPDATE folders SET deleted_at = ${NOW}, deleted_by = ? WHERE id = ?`, [user.id, id]);
    return ctx.folders.get(id);
  });
}

// ── 파일 ──
async function findFileRow(id, db = pool) {
  const [rows] = await db.query(
    `SELECT ${FILE_COLUMNS}, fi.stored_name AS storedName FROM files fi LEFT JOIN users u ON u.id = fi.uploaded_by WHERE fi.id = ?`,
    [id],
  );
  return rows[0] ?? null;
}

// 보이는 파일 + 그 폴더에 need 권한 (못 보면 404)
// db: 트랜잭션 안에서 부를 때는 그 연결(conn)을 넘긴다 — 연결을 하나 더 빌리면 동시에 여럿이 저장할 때 연결이 바닥나 서버가 멈춤
export async function findFile(user, id, need = 'view', db = pool) {
  const row = await findFileRow(id, db);
  const ctx = await loadContext(db);
  if (!row || row.deletedAt || isHidden(ctx.folders, row.folderId)) throw new DriveError(404, '파일을 찾을 수 없어요.');
  const rank = assertFile(user, ctx, row.folderId, row.name, need);
  return { ...toFile(row), storedName: row.storedName, myLevel: levelName(rank) };
}

// 채팅 파일 카드 (11단계): 카드를 보는 사람의 권한으로 확인 (공유한 사람 권한이 아님). 못 보면 404 → 화면은 🔒
// 폴더는 이름만 (위 폴더 경로에는 그 사람이 못 보는 폴더가 있을 수 있어서)
export async function fileCard(user, id) {
  const file = await findFile(user, id, 'view');
  const ctx = await loadContext();
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    updatedAt: file.updatedAt,
    folderId: file.folderId,
    folderName: ctx.folders.get(file.folderId)?.name ?? '',
  };
}

// 파일 알림 (11단계): 이 폴더를 볼 수 있는 사람만 골라냄. 부서·역할은 DB 에서 지금 값으로 다시 읽음
// (접속할 때 기억해 둔 값이면 그사이 부서가 바뀐 사람에게 파일 이름이 갈 수 있음)
export async function viewersOf(folderId, userIds) {
  if (!userIds.length) return { folder: null, userIds: [] };
  const ctx = await loadContext();
  const folder = ctx.folders.get(folderId);
  if (!folder || isHidden(ctx.folders, folderId)) return { folder: null, userIds: [] };
  const [users] = await pool.query('SELECT id, role, department FROM users WHERE id IN (?)', [userIds]);
  return {
    folder: { id: folder.id, name: folder.name },
    userIds: users.filter((u) => rankIn(u, folderId, ctx.folders, ctx.perms) >= 1).map((u) => u.id),
  };
}

// ── 봇 (12단계) ──
// 봇이 읽어도 되는 폴더: 이 폴더나 위 폴더에 "봇 허용"이 켜져 있음. 권한처럼 상속을 끊은 폴더(🔒)에서 멈춘다
function botEnabledIn(map, id) {
  for (let cur = map.get(id), steps = 0; cur && steps < 1000; cur = map.get(cur.parentId), steps++) {
    if (cur.botEnabled) return true;
    if (!cur.inherit) return false;
  }
  return false;
}

// 봇이 조각을 만들어 둘 파일: 휴지통 아님 + 봇 허용 폴더 (권한은 질문할 때 따로 거른다)
export async function botReadableFiles() {
  const ctx = await loadContext();
  const [rows] = await pool.query(
    `SELECT id, folder_id AS folderId, original_name AS name, stored_name AS storedName, size_bytes AS size
       FROM files WHERE deleted_at IS NULL`,
  );
  // 지침서(봇 지침 폴더 · _지침서.md)는 "답할 자료"가 아니라 봇이 따르는 규칙이라 문서 검색에서 뺌
  return rows.filter((f) => !isHidden(ctx.folders, f.folderId) && botEnabledIn(ctx.folders, f.folderId) && f.name !== GUIDE_FILE && !inGuideRoot(ctx.folders, f.folderId));
}

// ── 파일 찾기 (GET /api/drive/search, 봇 "파일 찾아줘") ──
// 이름(포함), 날짜(바뀐 날 updated_at, 한국 시간 YYYY-MM-DD), 폴더(하위 폴더 포함), 종류(확장자)로. 내용 검색은 아님
// 권한: 이 사람이 볼 수 있는 폴더의 파일만 (못 보는 폴더를 고르면 404 — 폴더 내용 보기와 같음)
// D1 은 쿼리 하나에 값(?) 100개까지라 폴더 거르기는 SQL 이 아니라 메모리에서 (botReadableFiles 와 같은 방식)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const likeEscape = (t) => t.replace(/[\\%_]/g, (ch) => `\\${ch}`);
export async function searchFiles(user, { q = '', from = null, to = null, folderId = null, kind = null, limit = 20 } = {}) {
  const text = String(q ?? '').normalize('NFC').trim();
  if (text.length > 100) throw new DriveError(400, '찾을 이름은 100자까지예요.');
  for (const d of [from, to]) if (d && !DATE_RE.test(d)) throw new DriveError(400, '날짜는 YYYY-MM-DD 모양으로 보내 주세요.');
  if (kind && !KIND_EXTS[kind]) throw new DriveError(400, `종류는 ${FILE_KINDS.join(', ')} 중 하나예요.`);
  const max = Math.min(Math.max(Number(limit) || 20, 1), 50);

  const ctx = await loadContext();
  let inside = null;
  if (folderId !== null) {
    requireFolder(user, ctx, folderId, 'view');
    inside = new Set(subtree(ctx.folders, folderId).map((f) => f.id));
  }
  const conds = ['fi.deleted_at IS NULL'];
  const params = [];
  if (text) {
    conds.push("fi.original_name LIKE ? ESCAPE '\\'");
    params.push(`%${likeEscape(text)}%`);
  }
  if (from) {
    conds.push('fi.updated_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    conds.push('fi.updated_at <= ?');
    params.push(`${to} 23:59:59`);
  }
  if (kind) {
    conds.push(`(${KIND_EXTS[kind].map(() => 'lower(fi.original_name) LIKE ?').join(' OR ')})`);
    params.push(...KIND_EXTS[kind].map((ext) => `%.${ext}`));
  }
  const [rows] = await pool.query(
    `SELECT ${FILE_COLUMNS} FROM files fi LEFT JOIN users u ON u.id = fi.uploaded_by
      WHERE ${conds.join(' AND ')} ORDER BY fi.updated_at DESC, fi.id DESC LIMIT 1000`,
    params,
  );
  const visible = rows.filter((r) => fileRank(user, ctx, r.folderId, r.name) > 0 && (!inside || inside.has(r.folderId)));
  return {
    files: visible.slice(0, max).map((r) => ({ ...toFile(r), folderName: ctx.folders.get(r.folderId)?.name ?? '' })),
    total: visible.length,
  };
}

// 이 사람이 need 등급 이상인 폴더의 파일만 (files: [{ folderId, … }])
export async function filterByRank(user, files, need) {
  const ctx = await loadContext();
  return files.filter((f) => fileRank(user, ctx, f.folderId, f.name) >= rankOf(need));
}

// 봇이 답할 때 쓸 수 있는 폴더 id 목록
// - userIds: 이 사람들 "모두"가 볼 수 있는 폴더 (봇 1:1 방 = 묻는 사람 한 명)
// - everyone: 모든 직원이 볼 수 있는 폴더만 (단체방. 누구나 들어와 지난 대화를 볼 수 있어서)
// 부서·역할은 DB 에서 지금 값으로 다시 읽는다 (접속할 때 기억해 둔 값이면 그사이 바뀐 권한이 반영 안 됨)
export async function botFolderIdsFor(userIds, { everyone = false } = {}) {
  const ctx = await loadContext();
  let users;
  if (everyone) users = [{ id: 0, role: 'user', department: null }]; // 부서 없는 아무 직원 = "전체"에 준 권한만 통과
  else {
    if (!userIds.length) return [];
    [users] = await pool.query('SELECT id, role, department FROM users WHERE id IN (?)', [userIds]);
    if (users.length !== new Set(userIds).size) return []; // 없는 사람이 섞였으면 아무것도 안 씀 (안전하게)
  }
  return [...ctx.folders.keys()].filter(
    (id) => !isHidden(ctx.folders, id) && botEnabledIn(ctx.folders, id) && users.every((u) => rankIn(u, id, ctx.folders, ctx.perms) >= 1),
  );
}

// 올리기 전 확인: 그 폴더에 편집 권한
export async function assertCanUpload(user, folderId) {
  requireFolder(user, await loadContext(), folderId, 'edit');
}

// 이 폴더에 이 이름으로 새 파일을 만들 수 있나 (봇 확인 카드 전에): 편집 권한 + 팀 지침서 규칙
export async function assertCanCreate(user, folderId, name) {
  const ctx = await loadContext();
  requireFolder(user, ctx, folderId, 'edit');
  assertTeamGuideWrite(user, ctx, folderId, name);
}

// R2 에 올린 파일들을 DB 에 기록 (uploaded: [{ originalname, filename(R2 키), mimetype, size }])
// 실패하면 부른 쪽(drive.routes)이 R2 에 남은 파일을 지운다
export async function saveUploadedFiles(user, folderId, uploaded) {
  await assertCanUpload(user, folderId); // 올리는 동안 폴더가 휴지통에 갔거나 권한이 바뀌었을 수 있어서 한 번 더
  const rows = uploaded.map((f) => ({ ...f, name: uploadName(f.originalname) }));
  const ctx = await loadContext();
  for (const f of rows) assertTeamGuideWrite(user, ctx, folderId, f.name); // 팀 폴더 맨 위 _지침서.md 는 팀장만
  const results = await batch(
    rows.map((f) => [
      'INSERT INTO files (folder_id, original_name, stored_name, mime_type, size_bytes, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)',
      [folderId, f.name, f.filename, (f.mimetype || 'application/octet-stream').slice(0, 100), f.size, user.id],
    ]),
  );
  return rows.map((f, i) => ({ id: results[i].meta.last_row_id, name: f.name, size: f.size }));
}

// 이름 바꾸기·옮기기: 지금 폴더에 편집 권한, 옮길 폴더에도 편집 권한
export async function updateFile(user, id, { name, folderId }) {
  const file = await findFile(user, id, 'edit');
  let nextName = name === undefined ? file.name : cleanFileName(name);
  // 구글 문서는 끝(.gdoc 등)을 그대로 두고 앞 이름만 바꿈 / 보통 파일은 구글 문서 끝으로 바꿀 수 없음
  const extOf = (n) => path.extname(n).slice(1).toLowerCase();
  if (isGoogleStored(file.storedName)) {
    const ext = extOf(file.name);
    const base = stripGoogleExt(nextName).trim();
    if (!base) throw new DriveError(400, '이름을 입력해 주세요.');
    nextName = cleanFileName(`${base}.${ext}`);
  } else if (GOOGLE_EXTS.has(extOf(nextName))) {
    throw new DriveError(400, '.gdoc·.gsheet·.gslides 이름은 구글 문서에만 쓸 수 있어요.');
  }
  const nextFolder = folderId === undefined ? file.folderId : folderId;
  if (nextFolder !== file.folderId) await assertCanUpload(user, nextFolder);
  assertTeamGuideWrite(user, await loadContext(), nextFolder, nextName); // 다른 파일을 팀 지침서로 바꾸는 것도 팀장만
  await pool.query('UPDATE files SET original_name = ?, folder_id = ? WHERE id = ?', [nextName, nextFolder, id]);
  return { before: { name: file.name, folderId: file.folderId }, after: { id, name: nextName, folderId: nextFolder }, storedName: file.storedName };
}

export async function trashFile(user, id) {
  const file = await findFile(user, id, 'edit');
  await pool.query(`UPDATE files SET deleted_at = ${NOW}, deleted_by = ? WHERE id = ?`, [user.id, id]);
  return file;
}

// ── 휴지통 ──
// 직접 지운 것 중, 그 자리에 편집 권한이 있는 것만 보여 준다 (복원 = 편집, 영구 삭제 = 관리)
export async function listTrash(user) {
  const ctx = await loadContext();
  const rank = (folderId) => rankIn(user, folderId, ctx.folders, ctx.perms);
  const parentVisible = (parentId) => parentId === null || !isHidden(ctx.folders, parentId);
  const where = (folderId) => {
    if (folderId === null) return '드라이브';
    const names = [];
    for (let cur = ctx.folders.get(folderId); cur && names.length < 1000; cur = ctx.folders.get(cur.parentId)) names.unshift(cur.name);
    return names.join(' / ');
  };
  const [folderRows] = await pool.query(
    `SELECT f.id, f.parent_id AS parentId, f.name, f.deleted_at AS deletedAt, u.nickname AS deletedBy
       FROM folders f LEFT JOIN users u ON u.id = f.deleted_by
      WHERE f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC`,
  );
  const [fileRows] = await pool.query(
    `SELECT fi.id, fi.folder_id AS folderId, fi.original_name AS name, fi.size_bytes AS size,
            fi.deleted_at AS deletedAt, u.nickname AS deletedBy
       FROM files fi LEFT JOIN users u ON u.id = fi.deleted_by
      WHERE fi.deleted_at IS NOT NULL ORDER BY fi.deleted_at DESC`,
  );
  return {
    folders: folderRows
      .filter((f) => parentVisible(f.parentId) && rank(f.id) >= rankOf('edit'))
      .map((f) => ({ ...f, from: where(f.parentId), canPurge: rank(f.id) >= rankOf('manage') })),
    files: fileRows
      .filter((f) => !isHidden(ctx.folders, f.folderId) && fileRank(user, ctx, f.folderId, f.name) >= rankOf('edit'))
      .map((f) => ({ ...f, size: Number(f.size), from: where(f.folderId), canPurge: fileRank(user, ctx, f.folderId, f.name) >= rankOf('manage') })),
  };
}

// 휴지통 안 항목의 권한 확인 (휴지통에 있으니 "숨김" 판정 없이 권한만)
function requireInTrash(user, ctx, folderId, need) {
  return assertCan(user, folderId, need, ctx.folders, ctx.perms, { notFound: '휴지통에서 찾을 수 없어요.' });
}

export async function restoreFolder(user, id) {
  return withLock(TREE_LOCK, async (conn) => {
    const ctx = await loadContext(conn);
    const folder = ctx.folders.get(id);
    if (!folder?.deletedAt) throw new DriveError(404, '휴지통에 없는 폴더예요.');
    requireInTrash(user, ctx, id, 'edit');
    if (folder.parentId !== null && isHidden(ctx.folders, folder.parentId)) throw new DriveError(409, '위 폴더가 휴지통에 있어요. 위 폴더를 먼저 복원해 주세요.');
    try {
      assertNoSibling(ctx.folders, folder.parentId, folder.name, id);
    } catch {
      throw new DriveError(409, '같은 위치에 같은 이름의 폴더가 있어요. 그 폴더 이름을 바꾼 뒤 복원해 주세요.');
    }
    await conn.query('UPDATE folders SET deleted_at = NULL, deleted_by = NULL WHERE id = ?', [id]);
    return folder;
  });
}

export async function restoreFile(user, id) {
  const row = await findFileRow(id);
  if (!row?.deletedAt) throw new DriveError(404, '휴지통에 없는 파일이에요.');
  const ctx = await loadContext();
  assertFile(user, ctx, row.folderId, row.name, 'edit', '휴지통에서 찾을 수 없어요.');
  if (isHidden(ctx.folders, row.folderId)) throw new DriveError(409, '들어 있던 폴더가 휴지통에 있어요. 폴더를 먼저 복원해 주세요.');
  await pool.query('UPDATE files SET deleted_at = NULL, deleted_by = NULL WHERE id = ?', [id]);
  return toFile(row);
}

export const removeStored = (names) => (names.length ? storage().delete(names).catch((err) => console.error('[R2 삭제]', err)) : Promise.resolve());

// 영구 삭제: 휴지통에 있는 것만, 관리 권한. 폴더면 아래 폴더·파일까지 DB와 디스크에서 지운다.
// 파일 → 가장 깊은 폴더부터 한 단계씩 지운다 (D1 batch = 한 트랜잭션)
export async function purgeFolder(user, id) {
  const result = await withLock(TREE_LOCK, async (conn) => {
    const ctx = await loadContext(conn);
    const folder = ctx.folders.get(id);
    if (!folder?.deletedAt) throw new DriveError(404, '휴지통에 없는 폴더예요.');
    requireInTrash(user, ctx, id, 'manage');
    const tree = subtree(ctx.folders, id);
    const ids = tree.map((t) => t.id);
    // 지우는 batch 맨 앞에서 저장 이름을 읽음 → 같은 트랜잭션이라 그 사이 편집기가 저장해도 바뀐 이름까지 정확히
    const maxDepth = Math.max(...tree.map((t) => t.depth));
    const steps = [
      ['SELECT stored_name AS storedName FROM files WHERE folder_id IN (?)', [ids]],
      [
        'SELECT g.file_id AS fileId, g.google_id AS googleId, g.owner_id AS ownerId FROM google_files g JOIN files fi ON fi.id = g.file_id WHERE fi.folder_id IN (?)',
        [ids],
      ],
      ['DELETE FROM files WHERE folder_id IN (?)', [ids]],
    ];
    for (let depth = maxDepth; depth >= 0; depth--) {
      steps.push(['DELETE FROM folders WHERE id IN (?)', [tree.filter((t) => t.depth === depth).map((t) => t.id)]]);
    }
    const [files, google] = await batch(steps);
    return { folder, storedNames: files.results.map((f) => f.storedName), google: google.results };
  });
  await removeStored(result.storedNames.filter((n) => !isGoogleStored(n))); // DB 반영이 끝난 뒤에 R2 파일 삭제 (구글 문서는 R2 에 없음)
  return { folder: result.folder, fileCount: result.storedNames.length, google: result.google };
}

export async function purgeFile(user, id) {
  const row = await findFileRow(id);
  if (!row?.deletedAt) throw new DriveError(404, '휴지통에 없는 파일이에요.');
  assertFile(user, await loadContext(), row.folderId, row.name, 'manage', '휴지통에서 찾을 수 없어요.');
  const [[google]] = await pool.query('SELECT google_id AS googleId, owner_id AS ownerId FROM google_files WHERE file_id = ?', [id]); // 지우면 같이 사라져서 먼저
  // 지우면서 그 순간의 저장 이름을 돌려받음 (그 사이 편집기가 저장했어도 새 이름으로 지움)
  const [gone] = await pool.query('DELETE FROM files WHERE id = ? AND deleted_at IS NOT NULL RETURNING stored_name AS storedName', [id]);
  if (!gone.length) throw new DriveError(404, '휴지통에 없는 파일이에요.');
  if (!isGoogleStored(gone[0].storedName)) await removeStored([gone[0].storedName]); // DB 반영이 끝난 뒤에 R2 파일 삭제 (구글 문서는 R2 에 없음)
  return { ...toFile(row), google: google ? [{ fileId: id, ...google }] : [] };
}

// ── 권한 설정 (관리 권한) ──
// 이 폴더에 직접 준 권한 + 위에서 이어받는 권한(상속이 켜져 있을 때, 끊긴 곳까지)
function describePermissions(user, ctx, id) {
  const folder = ctx.folders.get(id);
  const inherited = [];
  if (folder.inherit) {
    for (let cur = ctx.folders.get(folder.parentId), steps = 0; cur && steps < 1000; cur = ctx.folders.get(cur.parentId), steps++) {
      const grants = (ctx.perms.get(cur.id) ?? []).map(toGrant);
      if (grants.length) inherited.push({ folderId: cur.id, folderName: cur.name, grants });
      if (!cur.inherit) break;
    }
  }
  return {
    folder: {
      id,
      name: folder.name,
      inherit: folder.inherit,
      botEnabled: folder.botEnabled,
      botFromParent: folder.inherit && botEnabledIn(ctx.folders, folder.parentId), // 위 폴더에서 이미 봇 허용 (12단계)
      isRoot: folder.parentId === null,
    },
    grants: (ctx.perms.get(id) ?? []).map(toGrant),
    inherited,
    myLevel: levelName(rankIn(user, id, ctx.folders, ctx.perms)),
  };
}

export async function getPermissions(user, id) {
  const ctx = await loadContext();
  requireFolder(user, ctx, id, 'manage');
  return describePermissions(user, ctx, id);
}

// 권한 통째로 바꾸기 { inherit, botEnabled, grants: [{ type, userId?, department?, level }] }
// 바꾼 결과로 내가 이 폴더 관리 권한을 잃게 되면 거절 (실수로 아무도 관리 못 하는 폴더가 생기지 않게)
export async function setPermissions(user, id, { inherit, botEnabled, grants }) {
  const list = normalizeGrants(grants);
  return withLock(TREE_LOCK, async (conn) => {
    let ctx = await loadContext(conn);
    requireFolder(user, ctx, id, 'manage');
    const folder = ctx.folders.get(id);
    // 저장하기 전에 결과를 미리 계산해 봄: 내 관리 권한이 없어지면 거절 (D1 은 저장 뒤 되돌리기가 없어서 먼저 확인)
    const nextInherit = inherit === undefined ? folder.inherit : Boolean(inherit);
    const nextBot = botEnabled === undefined ? folder.botEnabled : Boolean(botEnabled);
    const preview = {
      folders: new Map(ctx.folders).set(id, { ...folder, inherit: nextInherit, botEnabled: nextBot }),
      perms: new Map(ctx.perms).set(
        id,
        list.map((g) => ({ folderId: id, type: g.type, userId: g.userId, department: g.department, level: g.level })),
      ),
    };
    if (rankIn(user, id, preview.folders, preview.perms) < rankOf('manage')) {
      throw new DriveError(400, '이대로 저장하면 내 관리 권한이 없어져요. 나에게 관리 권한을 남겨 두세요.');
    }
    // 폴더 설정 + 권한 줄 통째로 바꾸기 = batch 하나 (하나라도 실패하면 모두 취소)
    try {
      await batch([
        ['UPDATE folders SET inherit_permissions = ?, bot_enabled = ? WHERE id = ?', [nextInherit, nextBot, id]],
        ['DELETE FROM folder_permissions WHERE folder_id = ?', [id]],
        ...list.map((g) => [
          `INSERT INTO folder_permissions (folder_id, subject_type, user_id, department, subject_key, level, granted_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, g.type, g.userId, g.department, g.key, g.level, user.id],
        ]),
      ]);
    } catch (err) {
      if (err.code === 'ER_NO_REFERENCED_ROW_2') throw new DriveError(400, '권한 목록에 없는 사람이나 부서가 있어요.');
      throw err;
    }
    ctx = await loadContext(conn);
    return describePermissions(user, ctx, id);
  });
}

// ── 활동 기록 ──
export async function logActivity(userId, action, { folderId = null, fileId = null, detail = null } = {}) {
  await pool.query('INSERT INTO file_activity (user_id, action, folder_id, file_id, detail) VALUES (?, ?, ?, ?, ?)', [
    userId,
    action,
    folderId,
    fileId,
    detail ? JSON.stringify(detail) : null,
  ]);
}
