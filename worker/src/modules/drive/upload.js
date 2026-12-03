import { config } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';
import { DriveError } from './errors.js';
import { storage, uploadName } from './drive.service.js';
import { reserveR2Write } from '../../lib/r2Guard.js';

// 파일 올리기 (R2). Workers 무료 요금제는 요청 하나에 CPU 10ms 라서 multipart 를 풀지 않고,
// 화면이 파일 하나를 본문 그대로 보내면(헤더 X-File-Name) 그 흐름을 R2 로 바로 흘려 넣는다 → 서버 CPU·메모리를 거의 안 씀
// 저장 이름(R2 키)은 서버가 정한 무작위 32자 → 경로 조작·이름 충돌 방지

export const maxBytes = () => config.maxFileMb * 1024 * 1024;

// 헤더의 파일 이름 (화면이 encodeURIComponent 로 보냄)
export function headerName(c) {
  try {
    return decodeURIComponent(c.req.header('X-File-Name') ?? '');
  } catch {
    throw new DriveError(400, '파일 이름이 잘못됐어요.');
  }
}

// 본문 → R2. 돌려줌: { filename(R2 키), size, mimetype }
export async function streamToR2(c) {
  const length = Number(c.req.header('Content-Length'));
  if (!Number.isSafeInteger(length) || length < 0) throw new DriveError(411, '파일 크기를 알 수 없어요. 다시 올려 주세요.');
  if (length > maxBytes()) throw new DriveError(413, `파일 하나는 ${config.maxFileMb}MB까지 올릴 수 있어요.`);
  const mimetype = (c.req.header('Content-Type') || 'application/octet-stream').split(';')[0].trim().slice(0, 100);
  await reserveR2Write(length); // 추가 요금 막기: 저장 용량·하루 쓰기 횟수 상한 (lib/r2Guard.js)
  const filename = randomHex(16);
  const body = c.req.raw.body ?? new Uint8Array(0);
  const obj = await storage().put(filename, body, { httpMetadata: { contentType: mimetype } });
  return { filename, size: obj?.size ?? length, mimetype };
}

// 올리기 전 이름 검사 (실행 파일이면 R2 에 쓰기 전에 거절)
export const checkUploadName = (name) => uploadName(name);
