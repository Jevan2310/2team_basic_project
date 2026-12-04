// 파일에서 글자만 뽑기 — 브라우저에서 (AI 봇이 문서를 읽을 수 있게)
// 서버(Cloudflare Worker)는 CPU 10ms 한도가 있어서 PDF·엑셀 해석을 못 한다 → 여기서 뽑아 글만 보낸다 (botIndex.js)
// 글: txt·md·csv·tsv·json·log (UTF-8, 안 되면 EUC-KR) / 문서: pdf·docx·xlsx·pptx. 나머지는 null
// 읽는 형식 목록은 서버 worker/src/modules/bot/chunks.js 와 같게

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 이보다 큰 파일은 읽지 않음 (브라우저 메모리 보호)
const MAX_ZIP_ENTRY_BYTES = 30 * 1024 * 1024; // 문서 안 파일 하나가 풀었을 때 이보다 크다고 적혀 있으면 읽지 않음 (압축 폭탄 막기)
export const MAX_TEXT_CHARS = 300_000;

const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log']);
export const READABLE_EXT = new Set([...TEXT_EXT, 'pdf', 'docx', 'xlsx', 'pptx']);
export const extOf = (name) => (String(name).match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
export const canRead = (name) => READABLE_EXT.has(extOf(name));

function decodeText(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return XML_ENTITIES[code.toLowerCase()] ?? all;
  });
}

async function openZip(buf) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buf);
  for (const entry of Object.values(zip.files)) {
    if ((entry._data?.uncompressedSize ?? 0) > MAX_ZIP_ENTRY_BYTES) throw new Error('문서 안 내용이 너무 커요.');
  }
  return zip;
}
const readEntry = (zip, name) => zip.file(name)?.async('string') ?? Promise.resolve('');
const byNumber = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);

async function docxText(buf) {
  const zip = await openZip(buf);
  const xml = await readEntry(zip, 'word/document.xml');
  return decodeXml(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g, '\uE000$1\uE001') // 글자 칸 표시 (개인 사용 영역 문자라 문서에 없음)
      .replace(/<[^>]+>/g, '')
      .replace(/\uE000|\uE001/g, ''),
  );
}

async function pptxText(buf) {
  const zip = await openZip(buf);
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(byNumber);
  const parts = [];
  for (const [i, name] of slides.entries()) {
    const xml = await readEntry(zip, name);
    const text = decodeXml(xml.replace(/<\/a:p>/g, '\n').replace(/<a:t>([\s\S]*?)<\/a:t>/g, '$1').replace(/<[^>]+>/g, ''));
    if (text.trim()) parts.push(`[슬라이드 ${i + 1}]\n${text.trim()}`);
  }
  return parts.join('\n\n');
}

async function xlsxText(buf) {
  const zip = await openZip(buf);
  const shared = [];
  const sst = await readEntry(zip, 'xl/sharedStrings.xml');
  for (const si of sst.match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    shared.push(decodeXml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  }
  const workbook = await readEntry(zip, 'xl/workbook.xml');
  const sheetNames = [...workbook.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeXml(m[1]));
  const sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort(byNumber);
  const parts = [];
  for (const [i, name] of sheets.entries()) {
    const xml = await readEntry(zip, name);
    const lines = [];
    for (const row of xml.match(/<row[\s\S]*?<\/row>/g) ?? []) {
      const cells = [];
      for (const c of row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
        const type = c.match(/ t="([^"]+)"/)?.[1];
        const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        if (type === 's' && v !== undefined) cells.push(shared[Number(v)] ?? '');
        else if (type === 'inlineStr') cells.push(decodeXml(c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? ''));
        else if (v !== undefined) cells.push(decodeXml(v));
      }
      if (cells.some((x) => x.trim())) lines.push(cells.join(' | '));
    }
    if (lines.length) parts.push(`[시트 ${sheetNames[i] ?? i + 1}]\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

// PDF 글자 조각들 → 글. 조각 사이 띄어쓰기 되살리기
// - 크롬 등으로 만든 PDF 는 띄어쓰기를 보이지 않는 글자(\u0001 같은 제어 문자)로 넣는다 → 빈칸으로
// - 빈칸 글자 없이 위치만 떨어져 있는 조각은 간격(글자 높이의 15% 넘게)을 보고 빈칸
// - 줄이 바뀌었는데 줄 끝 표시(hasEOL)가 없으면 줄바꿈
export function joinPdfItems(items) {
  let out = '';
  let prev = null; // 앞 조각 { x끝, y, 높이 }
  for (const it of items) {
    // eslint-disable-next-line no-control-regex -- 일부러 제어 문자(보이지 않는 띄어쓰기)를 찾음
    const str = String(it.str ?? '').replace(/[\u0000-\u001f]/g, ' ');
    const [, , , , x = 0, y = 0] = it.transform ?? [];
    const h = Math.abs(it.height || 0) || 10;
    if (str && prev) {
      const sameLine = Math.abs(y - prev.y) < Math.max(h, prev.h) * 0.5;
      if (!sameLine && !out.endsWith('\n')) out += '\n';
      else if (sameLine && x - prev.end > Math.max(h, prev.h) * 0.15 && !/\s$/.test(out) && !/^\s/.test(str)) out += ' ';
    }
    out += str;
    if (it.hasEOL) out += '\n';
    if (str) prev = { end: x + (it.width || 0), y, h };
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ');
}

async function pdfText(buf) {
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc ||= workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0 });
  try {
    const doc = await task.promise;
    const parts = [];
    for (let p = 1; p <= doc.numPages; p += 1) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const text = joinPdfItems(content.items);
      if (text.trim()) parts.push(`[${p}쪽]\n${text.trim()}`);
      page.cleanup();
      if (parts.join('').length > MAX_TEXT_CHARS) break;
    }
    return parts.join('\n\n');
  } finally {
    await task.destroy();
  }
}

// 파일(Blob) → 글자. 읽을 수 없는 형식이면 null
export async function extractText(blob, name) {
  const ext = extOf(name);
  if (!READABLE_EXT.has(ext)) return null;
  if (blob.size > MAX_FILE_BYTES) throw new Error('파일이 너무 커서 읽지 않았어요.');
  const buf = await blob.arrayBuffer();
  let text;
  if (TEXT_EXT.has(ext)) text = decodeText(buf);
  else if (ext === 'docx') text = await docxText(buf);
  else if (ext === 'pptx') text = await pptxText(buf);
  else if (ext === 'xlsx') text = await xlsxText(buf);
  else text = await pdfText(buf);
  return text.slice(0, MAX_TEXT_CHARS);
}
