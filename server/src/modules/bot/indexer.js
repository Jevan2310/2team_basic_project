import { pool, withTx } from '../../db.js';
import { botReadableFiles, storedPath } from '../drive/drive.service.js';
import { extractText, toChunks } from './extract.js';

// 봇이 찾을 조각(file_chunks)을 드라이브와 맞춘다 (12단계)
// - 봇 허용 폴더의 파일: 내용(stored_name)이나 이름이 바뀌었으면 다시 만든다
// - 휴지통·영구 삭제·봇 허용을 끈 폴더의 파일: 조각을 지운다 (봇이 못 읽는 문서의 글은 남겨 두지 않음)
// 드라이브가 바뀔 때마다(drive.routes 의 changed) 잠깐 기다렸다 한 번에 맞춘다. 서버를 켤 때도 한 번.

async function indexFile(file) {
  let status = 'ok';
  let chunks = [];
  try {
    const text = await extractText(storedPath(file.storedName), file.name);
    if (text === null) status = 'unsupported';
    else if (!text) status = 'empty';
    else chunks = toChunks(text, file.name);
  } catch (err) {
    if (err.code === 'ENOENT') return false; // 그사이 편집기가 새 내용으로 바꿨음 → 다음 맞추기에서 새 내용으로
    console.error('[bot:index]', file.id, err.message);
    status = 'error';
  }
  try {
    await withTx(async (conn) => {
      await conn.query('DELETE FROM file_chunks WHERE file_id = ?', [file.id]);
      for (const [i, content] of chunks.entries()) {
        await conn.query('INSERT INTO file_chunks (file_id, chunk_index, content) VALUES (?, ?, ?)', [file.id, i, content]);
      }
      await conn.query(
        `INSERT INTO bot_index (file_id, stored_name, name, status, chunk_count) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE stored_name = VALUES(stored_name), name = VALUES(name), status = VALUES(status),
                                 chunk_count = VALUES(chunk_count), indexed_at = NOW()`,
        [file.id, file.storedName, file.name, status, chunks.length],
      );
    });
  } catch (err) {
    if (err.code === 'ER_NO_REFERENCED_ROW_2') return false; // 그사이 영구 삭제됨
    throw err;
  }
  return true;
}

export async function syncIndex() {
  const wanted = await botReadableFiles();
  const [rows] = await pool.query('SELECT file_id AS fileId, stored_name AS storedName, name FROM bot_index');
  const have = new Map(rows.map((r) => [r.fileId, r]));
  const wantedIds = new Set(wanted.map((f) => f.id));
  const drop = rows.filter((r) => !wantedIds.has(r.fileId)).map((r) => r.fileId);
  if (drop.length) {
    await pool.query('DELETE FROM file_chunks WHERE file_id IN (?)', [drop]);
    await pool.query('DELETE FROM bot_index WHERE file_id IN (?)', [drop]);
  }
  let indexed = 0;
  for (const f of wanted) {
    const h = have.get(f.id);
    if (h && h.storedName === f.storedName && h.name === f.name) continue;
    if (await indexFile(f)) indexed++;
  }
  return { indexed, removed: drop.length };
}

// 여러 번 바뀌어도 1.5초 뒤 한 번만. 맞추는 중에 또 바뀌면 끝난 뒤 한 번 더
let timer = null;
let running = false;
let again = false;

async function run() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const { indexed, removed } = await syncIndex();
    if (indexed || removed) console.log(`[bot:index] 새로 읽음 ${indexed}, 지움 ${removed}`);
  } catch (err) {
    console.error('[bot:index]', err);
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleIndexSync(0);
    }
  }
}

export function scheduleIndexSync(delayMs = 1500) {
  clearTimeout(timer);
  timer = setTimeout(run, delayMs);
  timer.unref?.();
}
