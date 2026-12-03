import { api } from '../lib/api.js';
import { canRead, extractText } from './extractText.js';

// 봇이 읽을 글 보내기 (Cloudflare 판). 서버는 CPU 10ms 라서 글 뽑기를 브라우저가 맡는다.
//   indexFile(token, { id, name, version }, blob)  파일을 올리거나 편집기로 저장한 직후 (가진 내용 그대로)
//   syncPending(token)  드라이브·봇 방을 열 때: 아직 안 읽은 파일 중 내가 편집 권한이 있는 것을 받아 읽어서 보냄
// 서버가 봇 허용 폴더가 아니면 알아서 건너뛴다. 실패해도 화면 기능에는 영향 없음 (조용히 넘어감)

export async function indexFile(token, file, blob) {
  if (!file?.id || !file.version || !canRead(file.name)) return;
  let text = null;
  let status;
  try {
    text = await extractText(blob, file.name);
  } catch (err) {
    console.warn('[봇 글 뽑기]', file.name, err.message);
    status = 'error';
  }
  await api(`/bot/index/${file.id}`, { method: 'PUT', token, body: { version: file.version, text, status } }).catch((err) => {
    if (err.status !== 409 && err.status !== 404) console.warn('[봇 글 보내기]', file.name, err.message);
  });
}

let running = null;
export function syncPending(token) {
  if (running) return running; // 한 번에 하나만
  running = (async () => {
    try {
      const { files } = await api('/bot/pending', { token });
      for (const f of files) {
        const { url } = await api(`/drive/files/${f.id}/link`, { method: 'POST', token, body: { inline: true } });
        const res = await fetch(url);
        if (!res.ok) continue;
        await indexFile(token, f, await res.blob());
      }
    } catch (err) {
      console.warn('[봇 글 맞추기]', err.message);
    } finally {
      running = null;
    }
  })();
  return running;
}
