import { useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { renderPages, downloadPdf } from './approvalPdf.js';

// 같은 페이지 이미지를 보이지 않는 틀에 A4로 깔고 브라우저 인쇄 창을 연다 (인쇄 창에서 "PDF로 저장"도 고를 수 있음)
function printPages(urls) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  const d = frame.contentDocument;
  d.open();
  d.write(`<!doctype html><html><head><title>출력</title><style>@page{size:A4;margin:0}html,body{margin:0}img{display:block;width:210mm;height:297mm;object-fit:contain;break-after:page}img:last-child{break-after:auto}</style></head><body>${urls.map((u) => `<img src="${u}">`).join('')}</body></html>`);
  d.close();
  const imgs = [...d.images];
  Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })))).then(() => {
    const w = frame.contentWindow;
    w.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 0));
    w.focus();
    w.print();
    setTimeout(() => frame.isConnected && frame.remove(), 60_000); // afterprint 를 못 받는 브라우저 대비
  });
}

// PDF 미리보기 (시연): PDF 파일과 같은 페이지 이미지를 그대로 보여 주고, 같은 이미지로 저장한다.
// printable: "출력" 버튼(인쇄)도 보여 준다 — 결재 화면의 "출력" = 미리보기 → 여기서 출력 (점검표 a8)
// doc 은 바뀔 때만 새 객체여야 한다 (부모에서 useMemo/useState 로 고정)
export function PdfPreview({ doc, extra, onSaved, printable = false }) {
  const { user } = useAuth();
  const meName = user?.nickname; // 문서의 '나' 를 로그인한 사람 이름으로
  const [pages, setPages] = useState(null); // { canvases, urls }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    renderPages(doc, { meName }).then((canvases) => {
      if (alive) setPages({ canvases, urls: canvases.map((c) => c.toDataURL('image/jpeg', 0.9)) });
    });
    return () => {
      alive = false;
    };
  }, [doc, meName]);

  const save = async () => {
    setBusy(true);
    const result = await downloadPdf(doc, pages?.canvases);
    setBusy(false);
    onSaved?.(result);
  };

  return (
    <div className="ap-pdf">
      <div className="ap-pdf-bar">
        {extra}
        {doc.sample && <span className="tt-tag red">샘플</span>}
        <span className="muted">{pages ? `A4 · ${pages.urls.length}쪽` : '그리는 중…'}</span>
        <button type="button" className={printable ? '' : 'primary'} onClick={save} disabled={!pages || busy}>
          {doc.sample ? '샘플 PDF 저장' : 'PDF 저장'}
        </button>
        {printable && (
          <button type="button" className="primary" onClick={() => printPages(pages.urls)} disabled={!pages}>
            출력
          </button>
        )}
      </div>
      <div className="ap-pdf-pages">
        {pages?.urls.map((u, i) => (
          <img key={i} src={u} alt={`${i + 1}쪽 미리보기`} />
        ))}
      </div>
    </div>
  );
}

export default function PdfPreviewDialog({ doc, onClose, onSaved }) {
  return (
    <Dialog title={`출력 미리보기 — ${doc.id}`} onClose={onClose} wide>
      <PdfPreview doc={doc} onSaved={onSaved} printable />
    </Dialog>
  );
}
