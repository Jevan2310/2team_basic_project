import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

// 파일에서 글자만 뽑기 (12단계 봇이 읽을 수 있게)
// 글: txt·md·csv·tsv·json·log (UTF-8, 안 되면 EUC-KR) / 문서: pdf·docx·xlsx·pptx
// 그림·압축 파일 등 나머지는 읽지 않는다 (null)

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 이보다 큰 파일은 읽지 않음 (서버 메모리 보호)
const MAX_ZIP_ENTRY_BYTES = 30 * 1024 * 1024; // 문서 안 파일 하나가 풀었을 때 이보다 크다고 적혀 있으면 읽지 않음 (압축 폭탄 막기)
export const MAX_TEXT_CHARS = 300_000; // 한 파일에서 이만큼까지만 (조각 수가 끝없이 늘지 않게)

const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log']);
export const READABLE_EXT = new Set([...TEXT_EXT, 'pdf', 'docx', 'xlsx', 'pptx']);

export const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

// UTF-8 로 읽고, 깨지면 EUC-KR (한국 엑셀에서 저장한 csv 등). 맨 앞 BOM 은 뺀다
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
  const zip = await JSZip.loadAsync(buf);
  for (const entry of Object.values(zip.files)) {
    if ((entry._data?.uncompressedSize ?? 0) > MAX_ZIP_ENTRY_BYTES) throw new Error('문서 안 내용이 너무 커요.');
  }
  return zip;
}
const readEntry = (zip, name) => zip.file(name)?.async('string') ?? Promise.resolve('');
// "slide12.xml" 처럼 이름 속 숫자 순서로
const byNumber = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);

// 워드: 문단(w:p)마다 줄 바꿈, 글자(w:t), 탭
async function docxText(buf) {
  const zip = await openZip(buf);
  const xml = await readEntry(zip, 'word/document.xml');
  return decodeXml(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g, '\u0001$1\u0002')
      .replace(/<[^>]+>/g, '')
      .replace(/\u0001|\u0002/g, ''),
  );
}

// 파워포인트: 슬라이드 순서대로, 문단(a:p)마다 줄 바꿈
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

// 엑셀: 시트마다 "[시트 이름]" 다음 줄마다 칸을 " | " 로 이어서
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
        else if (type === 'inlineStr') cells.push(decodeXml((c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '')));
        else if (v !== undefined) cells.push(decodeXml(v));
      }
      if (cells.some((x) => x.trim())) lines.push(cells.join(' | '));
    }
    if (lines.length) parts.push(`[시트 ${sheetNames[i] ?? i + 1}]\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

// PDF: 쪽마다 글자 조각을 이어 붙임 (그림으로만 된 스캔 PDF 는 글자가 없음)
async function pdfText(buf) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: false, verbosity: 0 });
  try {
    const doc = await task.promise;
    const parts = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const text = content.items.map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : '')).join('');
      if (text.trim()) parts.push(`[${p}쪽]\n${text.trim()}`);
      page.cleanup();
      if (parts.join('').length > MAX_TEXT_CHARS) break;
    }
    return parts.join('\n\n');
  } finally {
    await task.destroy();
  }
}

// 파일 → 글자. 읽을 수 없는 형식이면 null, 크기 초과면 throw
export async function extractText(filePath, name) {
  const ext = extOf(name);
  if (!READABLE_EXT.has(ext)) return null;
  const buf = await readFile(filePath);
  if (buf.length > MAX_FILE_BYTES) throw new Error('파일이 너무 커서 읽지 않았어요.');
  let text;
  if (TEXT_EXT.has(ext)) text = decodeText(buf);
  else if (ext === 'docx') text = await docxText(buf);
  else if (ext === 'pptx') text = await pptxText(buf);
  else if (ext === 'xlsx') text = await xlsxText(buf);
  else text = await pdfText(buf);
  return text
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
    // 문단 하나가 너무 길면 size 단위로 자른다
    for (let i = 0; i < para.length; i += size) pieces.push(para.slice(i, i + size));
  }
  const chunks = [];
  let cur = '';
  for (const piece of pieces) {
    if (cur && cur.length + piece.length + 2 > size) {
      chunks.push(cur);
      cur = cur.slice(-overlap); // 겹치는 부분
    }
    cur = cur ? `${cur}\n\n${piece}` : piece;
  }
  if (cur.trim()) chunks.push(cur);
  return chunks.map((c) => head + c.trim());
}
