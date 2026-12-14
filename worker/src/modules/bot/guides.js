import { pool } from '../../lib/db.js';
import { storage, findFile, loadContext } from '../drive/drive.service.js';
import { GUIDE_ROOT, GUIDE_FILE } from '../drive/guides.js';
import { isGoogleStored } from '../drive/googleKinds.js';

// ── 봇이 따르는 지침서 읽기 (설계: 팀 노트 "AI봇-지침서-설계") ──
// 1차 "봇 지침/_지침서.md" + 기능별 "봇 지침/<주제>.md": 서버가 직접 읽음 (묻는 사람 권한과 상관없이 — 봇은 누구에게나 이 규칙대로)
// 2차 "<팀 폴더>/_지침서.md": 묻는 사람 부서의 것을 서버가 읽음
// 3차 "<세부 폴더>/_지침서.md": read_guide 도구가 묻는 사람 권한으로 (findFile) — 못 보는 폴더면 안 읽힘
// 읽은 글은 AI 지시에만 넣고 채팅 화면으로 보내지 않는다

const MAX_MAIN = 4000; // 1차 · 2차 (AI 지시에 늘 붙음 → 짧게)
const MAX_TOPIC = 6000; // 기능별 · 3차 (필요할 때 하나만)

const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}\n…(길어서 잘림)` : text);

async function textOf(storedName, max) {
  if (!storedName || isGoogleStored(storedName)) return null;
  const obj = await storage().get(storedName);
  return obj ? clip((await obj.text()).trim(), max) : null;
}

// 맨 위 폴더 하나 (이름으로)
async function topFolder(name) {
  const [rows] = await pool.query('SELECT id FROM folders WHERE parent_id IS NULL AND name = ? AND deleted_at IS NULL LIMIT 1', [name]);
  return rows[0]?.id ?? null;
}

async function fileIn(folderId, name) {
  const [rows] = await pool.query(
    'SELECT id, stored_name AS storedName FROM files WHERE folder_id = ? AND original_name = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
    [folderId, name],
  );
  return rows[0] ?? null;
}

// 1차 지침서 + 기능별 지침 이름 목록
export async function mainGuide() {
  const root = await topFolder(GUIDE_ROOT);
  if (!root) return { text: null, topics: [] };
  const [rows] = await pool.query(
    "SELECT id, original_name AS name, stored_name AS storedName FROM files WHERE folder_id = ? AND deleted_at IS NULL AND lower(original_name) LIKE '%.md' ORDER BY original_name",
    [root],
  );
  const main = rows.find((r) => r.name === GUIDE_FILE);
  return {
    fileId: main?.id ?? null,
    text: main ? await textOf(main.storedName, MAX_MAIN) : null,
    topics: rows.filter((r) => r.name !== GUIDE_FILE).map((r) => r.name.replace(/\.md$/i, '')),
  };
}

// 기능별 지침 하나 (read_guide topic)
export async function topicGuide(topic) {
  const root = await topFolder(GUIDE_ROOT);
  if (!root) return null;
  const name = `${String(topic ?? '').trim().replace(/\.md$/i, '')}.md`;
  if (name === GUIDE_FILE) return null; // 1차는 이미 지시에 들어 있음
  const f = await fileIn(root, name);
  return f ? textOf(f.storedName, MAX_TOPIC) : null;
}

// 2차: 묻는 사람 부서의 팀 지침서
export async function teamGuide(department) {
  if (!department) return null;
  const folder = await topFolder(department);
  if (!folder) return null;
  const f = await fileIn(folder, GUIDE_FILE);
  return f ? { fileId: f.id, text: await textOf(f.storedName, MAX_MAIN) } : null;
}

// 3차: 이 폴더(또는 위로 올라가며 가장 가까운 폴더)의 _지침서.md — 묻는 사람이 볼 수 있을 때만. 2차(팀 폴더 맨 위)는 빼고
export async function folderGuide(user, folderId) {
  const ctx = await loadContext();
  for (let cur = ctx.folders.get(folderId), steps = 0; cur && steps < 50; cur = ctx.folders.get(cur.parentId), steps++) {
    if (cur.parentId === null) return null; // 맨 위 = 2차 (지시에 이미 있음) 또는 봇 지침
    const f = await fileIn(cur.id, GUIDE_FILE);
    if (!f) continue;
    try {
      const file = await findFile(user, f.id, 'view'); // 권한 확인 (못 보면 404)
      return { folder: cur.name, text: await textOf(file.storedName, MAX_TOPIC) };
    } catch {
      return null;
    }
  }
  return null;
}
