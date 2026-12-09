import { COMPANY, buildPdf } from '../workspace/approvalPdf.js';
import { stripMarkdown } from '../lib/markdown.js';
import { dotDate } from './docStore.js';

// 발신 공문을 공문 서식으로 (A4 캔버스 → 미리보기 이미지 · PDF). 결재 PDF 와 같은 방식 (approvalPdf.js 의 buildPdf)
// 서식 (행정 공문 모양을 단순하게):
//   회사명(가운데, 크게) → 수신 · (참조) · 제목 → 굵은 선 → 본문 + "끝." → 붙임 → 발신 명의(가운데, 크게)
//   → 아래 칸: 담당 · 시행(문서번호 · 날짜) · 상대 문서번호
// 글자는 그림으로 들어가서 PDF 에서 복사·검색은 안 됨 (결재 PDF 와 같음)
const W = 1240;
const H = 1754;
const M = 120;
const CW = W - M * 2;
const FONT = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const font = (size, bold = false) => `${bold ? '700 ' : ''}${size}px ${FONT}`;
const INK = '#111827';
const SUB = '#4b5563';
const RULE = '#1f2937';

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
      } else line = test;
    }
    out.push(line);
  }
  return out;
}

function newPage() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'top';
  return [c, g];
}

// doc: 발신 공문, fileNames: 붙임 파일 이름 목록 → 캔버스 목록
export function renderDocPages(doc, fileNames = []) {
  const pages = [];
  let [c, g] = newPage();
  pages.push(c);
  let y = M;

  // 회사명
  g.fillStyle = INK;
  g.font = font(46, true);
  g.textAlign = 'center';
  g.fillText(COMPANY.name, W / 2, y);
  y += 96;
  g.textAlign = 'left';

  // 수신 · 참조 · 제목
  const row = (label, value, bold = false) => {
    g.font = font(26, true);
    g.fillStyle = INK;
    g.fillText(label, M, y);
    g.font = font(26, bold);
    const lines = wrap(g, value, CW - 110);
    lines.forEach((l, i) => g.fillText(l, M + 110, y + i * 38));
    y += Math.max(1, lines.length) * 38 + 10;
  };
  row('수신', doc.org);
  if (doc.cc) row('(참조)', doc.cc);
  y += 6;
  row('제목', doc.title, true);
  g.fillStyle = RULE;
  g.fillRect(M, y + 4, CW, 3);
  y += 36;

  // 본문 (마크다운 기호 빼고) + 끝.
  let body = stripMarkdown(doc.body || '').trim();
  if (!/끝\.?\s*$/.test(body) && !fileNames.length) body = `${body}  끝.`;
  g.font = font(26);
  const lines = wrap(g, body, CW);
  const bottomLimit = H - M - 330; // 발신 명의 · 아래 칸 자리
  for (const l of lines) {
    if (y > bottomLimit) {
      [c, g] = newPage();
      pages.push(c);
      y = M;
      g.font = font(26);
    }
    g.fillStyle = INK;
    g.fillText(l, M, y);
    y += 42;
  }

  // 붙임
  if (fileNames.length) {
    y += 16;
    g.font = font(26, true);
    g.fillText('붙임', M, y);
    g.font = font(26);
    fileNames.forEach((name, i) => {
      const t = `${fileNames.length > 1 ? `${i + 1}. ` : ''}${name} 1부.${i === fileNames.length - 1 ? '  끝.' : ''}`;
      g.fillText(t, M + 90, y + i * 40);
    });
    y += fileNames.length * 40;
  }

  // 발신 명의 (마지막 쪽 아래쪽)
  const signY = Math.max(y + 90, H - M - 300);
  g.font = font(42, true);
  g.textAlign = 'center';
  g.fillStyle = INK;
  g.fillText(doc.signer || `${COMPANY.name} 대표이사`, W / 2, signY);
  g.textAlign = 'left';

  // 아래 칸
  const boxY = H - M - 150;
  g.fillStyle = RULE;
  g.fillRect(M, boxY, CW, 2);
  g.font = font(22);
  g.fillStyle = SUB;
  const sent = doc.sentAt ? dotDate(doc.sentAt.slice(0, 10)) : dotDate(doc.docDate);
  const lines2 = [
    `담당  ${doc.assignee?.nickname ?? doc.createdBy?.nickname ?? ''}${doc.department ? ` (${doc.department})` : ''}`,
    `시행  ${doc.docNo} (${sent})${doc.status === '작성중' ? '   ※ 아직 발송 전 (작성중)' : doc.status === '철회' ? '   ※ 철회한 공문' : ''}`,
    ...(doc.original ? [`관련  ${doc.original.org} ${doc.original.orgRef || doc.original.docNo} (${dotDate(doc.original.docDate)}) 에 대한 회신`] : []),
  ];
  lines2.forEach((l, i) => g.fillText(l, M, boxY + 22 + i * 36));
  g.fillRect(M, boxY + 22 + lines2.length * 36 + 6, CW, 1);

  // 쪽 번호
  if (pages.length > 1) {
    pages.forEach((p, i) => {
      const pg = p.getContext('2d');
      pg.font = font(20);
      pg.fillStyle = SUB;
      pg.textAlign = 'center';
      pg.fillText(`${i + 1} / ${pages.length}`, W / 2, H - 70);
    });
  }
  return pages;
}

export const docPdfName = (doc) => `${doc.docNo}_${doc.title}.pdf`.replace(/[\\/:*?"<>|]/g, '_');

export function downloadDocPdf(doc, pages) {
  const blob = buildPdf(pages, `${doc.docNo} ${doc.title}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = docPdfName(doc);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
