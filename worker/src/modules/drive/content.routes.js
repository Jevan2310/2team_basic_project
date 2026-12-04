// [편집기 시험판 A] 드라이브 파일 "내용 바꾸기" (웹 편집기에서 저장)
// 이 파일과 drive.routes.js 의 `router.route('/', contentRoutes)` 한 줄만 지우면 서버 쪽이 원래대로 돌아간다 (DB 변경 없음)
import { Hono } from 'hono';
import { pool, NOW } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';
import * as drive from './drive.service.js';
import { streamToR2 } from './upload.js';
import { scheduleIndexSync } from '../bot/indexer.js';
import { isGoogleStored } from './googleKinds.js';

const router = new Hono();
const { versionOf } = drive;

// PUT /api/drive/files/:id/content  본문 = 새 내용 그대로, 헤더 X-Base-Version → { file: { id, size, updatedAt, version } }  (편집 권한)
// X-Base-Version: 편집기를 열 때 받은 판(내려받기 응답의 X-File-Version). 그사이 누가 먼저 저장했으면 409 (덮어쓰기 방지)
// 새 내용은 새 R2 키로 다 받은 뒤에만 바꿔 끼운다 → 저장 도중 끊겨도 원래 파일은 그대로
router.put('/files/:id/content', async (c) => {
  const user = c.get('user');
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw new drive.DriveError(404, '파일을 찾을 수 없어요.');
  const file = await drive.findFile(user, id, 'edit'); // R2 에 받기 전에 권한부터
  if (isGoogleStored(file.storedName)) throw new drive.DriveError(400, '구글 문서는 구글 편집 화면에서 저장돼요.');
  const base = c.req.header('X-Base-Version');
  if (!base) throw new drive.DriveError(400, '어느 판을 고친 것인지 알 수 없어요. 다시 열어 주세요.');
  if (base !== versionOf(file.storedName)) throw new drive.DriveError(409, '다른 사람이 먼저 이 파일을 저장했어요. 닫고 다시 열어 주세요.');

  const saved = await streamToR2(c);
  if (!saved.size) {
    await drive.removeStored([saved.filename]);
    return c.json({ message: '저장할 내용이 없어요.' }, 400);
  }
  // 판이 그대로일 때만 바꿔 끼움 (조건부 UPDATE 하나 = 동시에 둘이 저장해도 한 명만 성공). 바꾸기 전 이름은 RETURNING 으로 못 받아서 위에서 읽은 값
  const [done] = await pool.query(
    `UPDATE files SET stored_name = ?, size_bytes = ?, updated_at = ${NOW}
      WHERE id = ? AND stored_name = ? AND deleted_at IS NULL
      RETURNING id, size_bytes AS size, updated_at AS updatedAt, folder_id AS folderId, original_name AS name`,
    [saved.filename, saved.size, id, file.storedName],
  );
  if (!done.length) {
    await drive.removeStored([saved.filename]); // 저장 실패 → 새로 받은 내용 지움 (원래 파일은 그대로)
    throw new drive.DriveError(409, '다른 사람이 먼저 이 파일을 저장했어요. 닫고 다시 열어 주세요.');
  }
  const after = done[0];
  await drive.removeStored([file.storedName]); // 예전 내용 지우기 (버전 기록은 시험판에 없음)
  await drive
    .logActivity(user.id, 'edit', { fileId: after.id, folderId: after.folderId, detail: { name: after.name, size: Number(after.size) } })
    .catch(console.error);
  scheduleIndexSync(); // 봇: 바뀐 내용으로 조각 다시 만들기
  getIo().emit('drive:changed', {});
  return c.json({ file: { id: after.id, size: Number(after.size), updatedAt: after.updatedAt, version: versionOf(saved.filename) } });
});

export default router;
