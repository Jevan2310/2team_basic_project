import path from 'node:path';

// 봇이 읽는 글 조각 규칙 (글 뽑기는 브라우저 client/src/bot/extractText.js 가 하고, 서버는 조각내 저장만)
// 읽는 형식: 글(txt·md·csv·tsv·json·log) / 문서(pdf·docx·xlsx·pptx). 화면 쪽 목록과 같아야 한다
export const READABLE_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'pdf', 'docx', 'xlsx', 'pptx']);
export const MAX_TEXT_CHARS = 300_000; // 한 파일에서 이만큼까지만 (조각 수가 끝없이 늘지 않게)
export const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

// 받은 글 정리 (공백·줄 바꿈)
export function cleanText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

// 글을 800자 정도 조각으로 (문단 경계에서 자르고, 앞 조각 끝 100자를 겹쳐서 문장이 잘려도 찾을 수 있게)
// 조각마다 첫 줄에 파일 이름 → 이름으로도 찾고, AI 에게 보낼 때 어느 파일인지 알 수 있게
export function toChunks(text, fileName, { size = 800, overlap = 100 } = {}) {
  const head = `[${fileName}]\n`;
  const pieces = [];
  for (const para of text.split(/\n{2,}/)) {
    for (let i = 0; i < para.length; i += size) pieces.push(para.slice(i, i + size));
  }
  const chunks = [];
  let cur = '';
  for (const piece of pieces) {
    if (cur && cur.length + piece.length + 2 > size) {
      chunks.push(cur);
      cur = cur.slice(-overlap);
    }
    cur = cur ? `${cur}\n\n${piece}` : piece;
  }
  if (cur.trim()) chunks.push(cur);
  return chunks.map((c) => head + c.trim());
}
