import { pool, batch, NOW } from '../../lib/db.js';
import { waitUntil } from '../../env.js';
import { botReadableFiles, filterByRank, findFile, versionOf, DriveError } from '../drive/drive.service.js';
import { READABLE_EXT, extOf, cleanText, toChunks } from './chunks.js';

// 봇이 찾을 조각(file_chunks)을 드라이브와 맞춘다 (12단계, Cloudflare 판)
// Workers 무료 요금제는 CPU 10ms 라서 PDF·엑셀 글 뽑기를 서버가 못 한다 → 나눠서:
//   - 브라우저: 파일을 올리거나 편집기로 저장할 때, 그리고 드라이브·봇 방을 열 때 "읽어야 할 파일"을 받아 글을 뽑아 보냄
//     (client/src/bot/botIndex.js). 남이 보낸 글로 봇 답이 바뀌지 않게 그 폴더 "편집" 권한이 있는 사람만 보낼 수 있다
//   - 서버: 받은 글을 조각내 저장(saveIndex), 휴지통·영구 삭제·봇 허용을 끈 폴더의 조각은 지움(pruneIndex)

// 드라이브가 바뀔 때마다 (drive.routes 의 changed) → 응답 뒤에 정리 (쿼리만, CPU 거의 안 씀)
export function scheduleIndexSync() {
  waitUntil(pruneIndex());
}

// 봇이 못 읽게 된 파일의 조각 지우기
export async function pruneIndex() {
  const wanted = new Set((await botReadableFiles()).map((f) => f.id));
  const [rows] = await pool.query('SELECT file_id AS fileId FROM bot_index');
  const drop = rows.map((r) => r.fileId).filter((id) => !wanted.has(id));
  if (drop.length) {
    await batch([
      ['DELETE FROM file_chunks WHERE file_id IN (?)', [drop]],
      ['DELETE FROM bot_index WHERE file_id IN (?)', [drop]],
    ]);
  }
  return drop.length;
}

// 이 사람이 글을 뽑아 보내 줄 수 있는 파일: 봇 허용 폴더 + 읽을 수 있는 형식 + 아직 안 읽었거나 내용·이름이 바뀜 + 내가 편집 권한
export async function pendingFor(user, limit = 5) {
  const files = (await botReadableFiles()).filter((f) => READABLE_EXT.has(extOf(f.name)));
  const [rows] = await pool.query('SELECT file_id AS fileId, stored_name AS storedName, name FROM bot_index');
  const have = new Map(rows.map((r) => [r.fileId, r]));
  const stale = files.filter((f) => {
    const h = have.get(f.id);
    return !h || h.storedName !== f.storedName || h.name !== f.name;
  });
  const mine = await filterByRank(user, stale, 'edit');
  return mine.slice(0, limit).map((f) => ({ id: f.id, name: f.name, size: Number(f.size), version: versionOf(f.storedName) }));
}

// 브라우저가 뽑아 보낸 글 저장. text: 글 / null(읽을 수 없는 형식·실패), version: 글을 뽑은 판 (그사이 바뀌었으면 409)
// D1 은 쿼리 하나에 값(?) 100개까지 → 조각을 30개씩 묶어 넣는다
export async function saveIndex(user, fileId, { version, text, status }) {
  const file = await findFile(user, fileId, 'edit');
  if (version !== versionOf(file.storedName)) throw new DriveError(409, '그사이 파일이 바뀌었어요.');
  const readable = (await botReadableFiles()).some((f) => f.id === fileId);
  if (!readable) return { status: 'skipped', chunks: 0 }; // 봇 허용 폴더가 아님

  const clean = typeof text === 'string' ? cleanText(text) : null;
  const chunks = clean ? toChunks(clean, file.name) : [];
  const finalStatus = clean === null ? (status === 'error' ? 'error' : 'unsupported') : chunks.length ? 'ok' : 'empty';
  const steps = [['DELETE FROM file_chunks WHERE file_id = ?', [fileId]]];
  for (let i = 0; i < chunks.length; i += 30) {
    const rows = chunks.slice(i, i + 30).map((content, j) => [fileId, i + j, content]);
    steps.push(['INSERT INTO file_chunks (file_id, chunk_index, content) VALUES ?', [rows]]);
  }
  steps.push([
    `INSERT INTO bot_index (file_id, stored_name, name, status, chunk_count) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (file_id) DO UPDATE SET stored_name = excluded.stored_name, name = excluded.name, status = excluded.status,
       chunk_count = excluded.chunk_count, indexed_at = ${NOW}`,
    [fileId, file.storedName, file.name, finalStatus, chunks.length],
  ]);
  await batch(steps);
  return { status: finalStatus, chunks: chunks.length };
}
