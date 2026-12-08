// 전자결재 PDF (시연): 라이브러리 없이 A4 캔버스에 문서를 그리고, 그 페이지 이미지로 PDF 파일을 만든다.
// - 미리보기와 PDF 가 같은 페이지 이미지를 쓰므로 모양이 똑같다
// - window.print() 를 쓰지 않아서 인쇄 창을 막는 브라우저(Orca 내장 브라우저 등)에서도 파일로 저장된다
// - 글자는 그림으로 들어가서 PDF 에서 복사·검색은 안 된다 (운영에서는 서버에서 글꼴을 넣어 만드는 방식 권장)
// 출력 양식: 회사 헤더(로고·회사명) → 양식명·결재 상태 + 오른쪽 결재란 → 문서 정보 2행 표 → 본문 → 의견·처리 이력
import { FORMS, SAMPLE_SIGNATURE, docFields, lineResults, personInfo, purchaseTotal, statusLabel, won } from './approval.js';

// 회사 헤더 (데모용). 회사명·로고를 바꿀 때는 여기만 고친다
export const COMPANY = {
  name: '노바웍스 주식회사',
  logoText: 'N',
  logoColor: '#1f2a5c', // 남색
};

const W = 1240; // A4 세로 150dpi (210mm × 297mm)
const H = 1754;
const M = 100; // 인쇄 여백 약 17mm
const CW = W - M * 2;
const BOTTOM = H - M - 24; // 아래쪽 쪽번호 자리
const FONT = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const font = (size, bold = false) => `${bold ? '700 ' : ''}${size}px ${FONT}`;
const NAVY = COMPANY.logoColor;
const LINE = '#9ca3af';
const STATUS_STYLE = {
  '최종 승인': ['#dcfce7', '#15803d'],
  '전결 완료': ['#fef3c7', '#b45309'],
  반려: ['#fde8e8', '#c81e1e'],
  진행: ['#e3ebfb', '#1d4ed8'],
  임시: ['#eef0f3', '#4b5563'],
};
const RESULT_COLOR = { done: '#15803d', rejected: '#c81e1e', skipped: '#6b7280', now: '#1d4ed8', '': '#6b7280' };

// 글을 너비에 맞게 줄바꿈 (한글은 글자 단위, 가능하면 띄어쓰기에서)
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (line && ctx.measureText(test).width > maxW) {
        const sp = line.lastIndexOf(' ');
        if (sp > 0 && line.length - sp < 12) {
          out.push(line.slice(0, sp));
          line = line.slice(sp + 1) + ch;
        } else {
          out.push(line);
          line = ch;
        }
      } else {
        line = test;
      }
    }
    out.push(line);
  }
  return out;
}

// 양식 출력 예시에 쓰는 예시 서명 (실제 사람 서명이 아님)
function sampleSignature() {
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 220;
  const g = c.getContext('2d');
  g.strokeStyle = '#1f2937';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(60, 150);
  g.bezierCurveTo(90, 40, 140, 40, 150, 130);
  g.bezierCurveTo(160, 190, 210, 60, 240, 110);
  g.bezierCurveTo(270, 160, 300, 70, 340, 100);
  g.bezierCurveTo(380, 130, 420, 85, 470, 108);
  g.quadraticCurveTo(520, 125, 560, 92);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(120, 178);
  g.lineTo(500, 166);
  g.stroke();
  return c;
}

const loadImage = (src) =>
  src === SAMPLE_SIGNATURE
    ? Promise.resolve(sampleSignature())
    : new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });

// 그림을 상자 안에 비율 유지로 넣기
function drawContain(ctx, img, x, y, w, h) {
  const r = Math.min(w / img.width, h / img.height);
  const dw = img.width * r;
  const dh = img.height * r;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 문서 → A4 페이지 캔버스 목록. meName: '나' 대신 보여 줄 로그인한 사람 이름
export async function renderPages(doc, { meName } = {}) {
  const sigImages = new Map();
  for (const h of doc.history) {
    if (typeof h.signature === 'string' && !sigImages.has(h.signature)) sigImages.set(h.signature, await loadImage(h.signature));
  }
  const form = FORMS[doc.form];
  const nameOf = (n) => (n === '나' && meName ? meName : n);
  const labelOf = (n) => {
    const p = personInfo(doc, n);
    return p ? `${nameOf(n)} · ${p.team} ${p.title}` : nameOf(n);
  };
  const status = statusLabel(doc);
  const pages = [];
  let ctx;
  let y;

  const text = (s, x, yy, size, { bold = false, color = '#111827', align = 'left' } = {}) => {
    ctx.font = font(size, bold);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, yy);
    ctx.textAlign = 'left';
  };
  const fitText = (s, maxW, size, bold) => {
    ctx.font = font(size, bold);
    return wrap(ctx, s, maxW)[0] ?? '';
  };

  // 회사 헤더: 남색 정사각형 로고 + 회사명 (이어지는 페이지는 작게)
  const header = (first) => {
    const size = first ? 64 : 44;
    ctx.fillStyle = NAVY;
    roundRect(ctx, M, M, size, size, first ? 8 : 6);
    ctx.fill();
    text(COMPANY.logoText, M + size / 2, M + size * 0.16, size * 0.62, { bold: true, color: '#ffffff', align: 'center' });
    text(COMPANY.name, M + size + 16, M + size / 2 - (first ? 17 : 13), first ? 30 : 22, { bold: true, color: NAVY });
    const right = doc.sample ? '시연용 샘플' : first ? '전자결재 문서' : `${form.label} · ${doc.id} (이어서)`;
    text(right, M + CW, M + size / 2 - 12, first ? 22 : 18, { bold: Boolean(doc.sample), color: doc.sample ? '#c81e1e' : '#6b7280', align: 'right' });
    ctx.fillStyle = NAVY;
    ctx.fillRect(M, M + size + 14, CW, 3);
    y = M + size + 14 + 3 + (first ? 28 : 22);
  };
  const newPage = (first = false) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    pages.push(c);
    header(first);
  };
  const ensure = (h) => {
    if (y + h > BOTTOM) newPage();
  };
  const heading = (s) => {
    ensure(64);
    y += 14;
    ctx.fillStyle = NAVY;
    ctx.fillRect(M, y + 3, 6, 24);
    text(s, M + 16, y, 24, { bold: true });
    y += 42;
  };
  // 항목 한 줄: 왼쪽 이름, 오른쪽 값 (긴 값은 줄바꿈, 페이지를 넘으면 다음 페이지로 이어서)
  const LABEL_W = 200;
  const row = (label, value) => {
    ctx.font = font(21);
    const lines = wrap(ctx, value, CW - LABEL_W - 32);
    const LH = 31;
    let i = 0;
    while (i < lines.length) {
      ensure(LH + 22);
      const fit = Math.max(1, Math.floor((BOTTOM - y - 22) / LH));
      const chunk = lines.slice(i, i + fit);
      const h = chunk.length * LH + 22;
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(M, y, LABEL_W, h);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(M, y, CW, h);
      ctx.beginPath();
      ctx.moveTo(M + LABEL_W, y);
      ctx.lineTo(M + LABEL_W, y + h);
      ctx.stroke();
      text(i === 0 ? label : `${label} (이어서)`, M + 14, y + 11, 20, { bold: true, color: '#374151' });
      chunk.forEach((ln, k) => text(ln, M + LABEL_W + 16, y + 11 + k * LH, 21));
      y += h;
      i += chunk.length;
    }
  };

  newPage(true);

  // ── 양식명 · 결재 상태 · 제목 (왼쪽) + 결재란 (오른쪽) ──
  const approvers = lineResults(doc).slice(1).map((c, i) => ({ ...c, step: i + 1 }));
  const BOX_W = 152;
  const BOX_H = 200;
  const cols = Math.max(1, Math.min(approvers.length, 4)); // 많으면 다음 줄로 (칸 크기는 그대로)
  const rowsN = Math.ceil(approvers.length / cols);
  const boxAreaW = approvers.length ? cols * BOX_W : 0;
  const leftW = CW - boxAreaW - (boxAreaW ? 32 : 0);
  const top = y;

  ctx.font = font(44, true);
  const formLines = wrap(ctx, form.label, leftW);
  formLines.forEach((ln, k) => text(ln, M, top + k * 56, 44, { bold: true }));
  let ly = top + formLines.length * 56 + 6;
  const [bg, fg] = STATUS_STYLE[status] ?? STATUS_STYLE.진행;
  ctx.font = font(21, true);
  const pillW = ctx.measureText(status).width + 32;
  ctx.fillStyle = bg;
  roundRect(ctx, M, ly, pillW, 38, 19);
  ctx.fill();
  text(status, M + 16, ly + 8, 21, { bold: true, color: fg });
  ly += 54;
  ctx.font = font(23);
  for (const ln of wrap(ctx, doc.title, leftW)) {
    text(ln, M, ly, 23, { color: '#374151' });
    ly += 33;
  }

  const bx0 = M + CW - boxAreaW;
  approvers.forEach((c, idx) => {
    const x = bx0 + (idx % cols) * BOX_W;
    const by = top + Math.floor(idx / cols) * (BOX_H + 8);
    ctx.fillStyle = c.state === 'skipped' ? '#f3f4f6' : '#ffffff';
    ctx.fillRect(x, by, BOX_W, BOX_H);
    ctx.fillStyle = '#e8ebf2';
    ctx.fillRect(x, by, BOX_W, 36);
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, by, BOX_W, BOX_H);
    ctx.beginPath();
    ctx.moveTo(x, by + 36);
    ctx.lineTo(x + BOX_W, by + 36);
    ctx.stroke();
    const title = c.title ?? '';
    text(fitText(`${c.step}차${title ? ` · ${title}` : ''}`, BOX_W - 10, 17, true), x + BOX_W / 2, by + 9, 17, { bold: true, color: '#1f2937', align: 'center' });
    text(fitText(nameOf(c.who), BOX_W - 10, 21, true), x + BOX_W / 2, by + 46, 21, { bold: true, align: 'center' });
    const sx = x + 12;
    const sy = by + 76;
    const sw = BOX_W - 24;
    const sh = 62;
    const img = c.signature ? sigImages.get(c.signature) : null;
    if (img) drawContain(ctx, img, sx, sy, sw, sh);
    else if (c.state === 'skipped') {
      ctx.strokeStyle = LINE;
      ctx.beginPath();
      ctx.moveTo(sx, sy + sh);
      ctx.lineTo(sx + sw, sy);
      ctx.stroke();
    }
    text(fitText(c.result, BOX_W - 8, 18, true), x + BOX_W / 2, by + 146, 18, { bold: true, color: RESULT_COLOR[c.state], align: 'center' });
    if (c.at) text(fitText(c.at.length > 10 ? c.at.slice(5) : c.at, BOX_W - 8, 15), x + BOX_W / 2, by + 172, 15, { color: '#6b7280', align: 'center' });
  });
  const boxesH = approvers.length ? rowsN * BOX_H + (rowsN - 1) * 8 : 0;
  y = Math.max(ly, top + boxesH) + 26;

  // ── 문서 정보 2행 표: 문서번호 · 분류 / 기안자 · 기안일 ──
  const half = CW / 2;
  const IL = 130;
  const cells = [
    [['문서번호', doc.id], ['분류', `${form.category} · ${form.label}`]],
    [['기안자', labelOf(doc.drafter)], ['기안일', doc.date]],
  ];
  for (const pair of cells) {
    pair.forEach(([k, v], j) => {
      const x = M + j * half;
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(x, y, IL, 50);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, half, 50);
      ctx.beginPath();
      ctx.moveTo(x + IL, y);
      ctx.lineTo(x + IL, y + 50);
      ctx.stroke();
      text(k, x + 14, y + 14, 19, { bold: true, color: '#374151' });
      text(fitText(v, half - IL - 24, 20), x + IL + 14, y + 13, 20);
    });
    y += 50;
  }
  y += 12;

  // ── 본문 ──
  heading('내용');
  if (doc.form === 'purchase') {
    // 구매 내역 표: 품목 · 수량 · 단가 · 합계, 그 아래 구매 사유
    const v = doc.values;
    const colsW = [CW * 0.46, CW * 0.14, CW * 0.2, CW * 0.2];
    const heads = ['품목', '수량', '단가', '합계'];
    ctx.font = font(21);
    const itemLines = wrap(ctx, v.item, colsW[0] - 28);
    const vals = [null, `${Number(v.qty) || 0}개`, won(v.unitPrice), won(purchaseTotal(v))];
    const rowH = Math.max(50, itemLines.length * 31 + 20);
    ensure(46 + rowH);
    let x = M;
    heads.forEach((hd, k) => {
      ctx.fillStyle = '#e8ebf2';
      ctx.fillRect(x, y, colsW[k], 46);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, colsW[k], 46);
      text(hd, x + colsW[k] / 2, y + 12, 20, { bold: true, color: '#1f2937', align: 'center' });
      ctx.strokeRect(x, y + 46, colsW[k], rowH);
      if (k === 0) itemLines.forEach((ln, i) => text(ln, x + 14, y + 46 + 10 + i * 31, 21));
      else text(vals[k], x + colsW[k] - 14, y + 46 + 13, 21, { bold: k === 3, align: 'right' });
      x += colsW[k];
    });
    y += 46 + rowH;
    row('구매 사유', v.reason || '-');
    if (v.vendor) row('구매처', v.vendor);
  } else {
    for (const [k, v] of docFields(doc.form, doc.values)) row(k, v);
  }
  if (doc.final === '전결') {
    const d = doc.history.findLast((h) => h.action === '전결');
    row('전결 사유', d?.comment || '-');
    row('적용 규칙', d?.rule ?? '-');
    if (doc.skipped?.length) row('생략된 단계', doc.skipped.map((n) => `${labelOf(n)} (전결로 생략)`).join('\n'));
  }
  if (doc.status === '반려') row('반려 의견', doc.history.findLast((h) => h.action === '반려')?.comment ?? '-');
  if (form.note) row('처리 안내', form.note);

  // ── 결재 의견 · 처리 이력 (상단 결재란은 간결하게, 자세한 내용은 여기) ──
  heading('결재 의견 · 처리 이력');
  for (const h of doc.history) {
    const head = `${h.at}   ${h.action}   ${nameOf(h.who)}${h.title ? ` (${h.title})` : ''}`;
    ctx.font = font(19);
    const comment = h.comment ? wrap(ctx, `의견: ${h.comment}`, CW - 40) : [];
    ensure(34 + Math.min(comment.length, 2) * 29 + 12);
    let segStart = y; // 왼쪽 세로줄: 페이지가 바뀌면 그 페이지 부분만 따로 그린다
    const bar = () => {
      ctx.fillStyle = '#d1d5db';
      ctx.fillRect(M, segStart, 4, y - segStart);
    };
    text(fitText(head, CW - 24, 20, true), M + 20, y, 20, { bold: true });
    y += 32;
    for (const ln of comment) {
      if (y + 29 > BOTTOM) {
        bar();
        newPage();
        segStart = y;
      }
      text(ln, M + 20, y, 19, { color: '#374151' });
      y += 29;
    }
    bar();
    y += 12;
  }

  // ── 쪽번호 · 샘플 표시 (모든 페이지) ──
  pages.forEach((c, i) => {
    const g = c.getContext('2d');
    g.textBaseline = 'top';
    g.font = font(16);
    g.fillStyle = '#9ca3af';
    g.textAlign = 'left';
    g.fillText(`${COMPANY.name} · 전자결재${doc.sample ? ' · 시연용 샘플' : ' · 시연'}`, M, H - M + 8);
    g.textAlign = 'right';
    g.fillText(`${i + 1} / ${pages.length}`, W - M, H - M + 8);
    g.textAlign = 'left';
    if (doc.sample) {
      g.save();
      g.translate(W / 2, H / 2 + 120);
      g.rotate(-Math.PI / 6);
      g.globalAlpha = 0.08;
      g.font = font(150, true);
      g.fillStyle = '#c81e1e';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('시연용 샘플', 0, 0);
      g.restore();
    }
  });
  return pages;
}

// ── PDF 파일 만들기: 페이지마다 JPEG 그림 한 장 (PDF 1.4) ──
function dataUrlBytes(url) {
  const bin = atob(url.split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
// PDF 글자열(한글 포함)은 UTF-16BE 16진수로
const pdfText = (s) => `<FEFF${Array.from(String(s), (ch) => {
  const code = ch.codePointAt(0);
  if (code <= 0xffff) return code.toString(16).padStart(4, '0');
  const v = code - 0x10000;
  return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16)).padStart(8, '0');
}).join('').toUpperCase()}>`;

export function buildPdf(canvases, title = '') {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (x) => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(b);
    len += b.length;
  };
  const obj = (num, write) => {
    offsets[num] = len;
    push(`${num} 0 obj\n`);
    write();
    push('\nendobj\n');
  };
  const n = canvases.length;
  const total = 4 + n * 3; // 0(빈칸) 1 Catalog 2 Pages 3 Info + 페이지마다 Page·Contents·Image
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${canvases.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] /Count ${n} >>`));
  obj(3, () => push(`<< /Title ${pdfText(title)} /Producer (TAVO approval demo) >>`));
  canvases.forEach((c, i) => {
    const p = 4 + i * 3;
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im${i} ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`));
    const content = `q 595.28 0 0 841.89 0 0 cm /Im${i} Do Q`;
    obj(p + 1, () => {
      push(`<< /Length ${content.length} >>\nstream\n`);
      push(content);
      push('\nendstream');
    });
    const jpg = dataUrlBytes(c.toDataURL('image/jpeg', 0.92));
    obj(p + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      push(jpg);
      push('\nendstream');
    });
  });
  const xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let k = 1; k < total; k += 1) push(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export const pdfFileName = (doc) => `${doc.sample ? '샘플_' : ''}${doc.id}_${FORMS[doc.form].label}.pdf`.replace(/[\\/:*?"<>|]/g, '_');

// 파일로 내려받기 (pages 를 주면 다시 그리지 않음, opts 는 renderPages 와 같음)
export async function downloadPdf(doc, pages, opts) {
  const canvases = pages ?? (await renderPages(doc, opts));
  const blob = buildPdf(canvases, `${FORMS[doc.form].label} - ${doc.title}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = pdfFileName(doc);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return { pages: canvases.length, size: blob.size, name: a.download };
}

// 저장한 서명을 투명 PNG 파일로 내려받기
export function downloadSignature(name, src) {
  const a = document.createElement('a');
  a.href = src;
  a.download = `서명_${name}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
