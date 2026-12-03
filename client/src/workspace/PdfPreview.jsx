import { useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { renderPages, downloadPdf } from './approvalPdf.js';

// PDF 미리보기 (시연): PDF 파일과 같은 페이지 이미지를 그대로 보여 주고, 같은 이미지로 저장한다.
// doc 은 바뀔 때만 새 객체여야 한다 (부모에서 useMemo/useState 로 고정)
export function PdfPreview({ doc, extra, onSaved }) {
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
        <button type="button" className="primary" onClick={save} disabled={!pages || busy}>
          {doc.sample ? '샘플 PDF 저장' : 'PDF 저장'}
        </button>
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
    <Dialog title={`📄 PDF 미리보기 — ${doc.id}`} onClose={onClose} wide>
      <PdfPreview doc={doc} onSaved={onSaved} />
    </Dialog>
  );
}
