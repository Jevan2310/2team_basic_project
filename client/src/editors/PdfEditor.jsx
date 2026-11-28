import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import pdfCss from 'pdfjs-dist/web/pdf_viewer.css?inline';

// PDF: Mozilla PDF.js (Apache-2.0) — 보기 + 형광펜·글상자·그리기 주석, 저장하면 주석이 PDF 안에 들어간다
// (원래 글자를 고쳐 쓰는 편집은 아님)
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
const { AnnotationEditorType, AnnotationMode } = pdfjsLib;

// pdf_viewer.mjs 는 globalThis.pdfjsLib 를 읽으므로, 넣어 둔 뒤에 불러온다
let viewerModule;
const loadViewer = () => {
  globalThis.pdfjsLib = pdfjsLib;
  viewerModule ??= import('pdfjs-dist/web/pdf_viewer.mjs');
  return viewerModule;
};

// PDF.js CSS 는 앱과 이름이 겹치는 클래스(.dialog .page .error .sidebar)와 :root 설정이 있어서
// 1) PDF 화면이 열려 있을 때만 넣고 닫으면 빼며 2) 낮은 우선순위 층(@layer)에 넣어 앱 CSS 가 항상 이기게 한다
function usePdfCss() {
  useEffect(() => {
    const style = document.createElement('style');
    style.dataset.editor = 'pdfjs';
    style.textContent = `@layer pdfjs {\n${pdfCss}\n}`;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
}

const MODES = [
  { mode: AnnotationEditorType.NONE, label: '🖱️ 선택' },
  { mode: AnnotationEditorType.HIGHLIGHT, label: '🖍️ 형광펜' },
  { mode: AnnotationEditorType.FREETEXT, label: '🔤 글상자' },
  { mode: AnnotationEditorType.INK, label: '✏️ 그리기' },
];

export default function PdfEditor({ blob, readOnly, saverRef, onDirty }) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const docRef = useRef(null);
  const fitRef = useRef(true); // 쪽 너비에 맞춤 중 (＋/－ 로 직접 바꾸면 해제)
  const [mode, setMode] = useState(AnnotationEditorType.NONE);
  const [pages, setPages] = useState({ now: 1, total: 0 });
  const [error, setError] = useState('');
  usePdfCss();

  useEffect(() => {
    let cancelled = false;
    let task;
    let resizeObserver;
    (async () => {
      const { EventBus, PDFLinkService, PDFViewer, LinkTarget } = await loadViewer();
      if (cancelled) return;
      const eventBus = new EventBus();
      // 바깥 링크는 새 탭으로 (앱 화면이 다른 곳으로 가지 않게), 새 탭이 우리 화면을 건드리지 못하게 noopener
      const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' });
      const viewer = new PDFViewer({
        container: containerRef.current,
        eventBus,
        linkService,
        annotationEditorMode: readOnly ? AnnotationEditorType.DISABLE : AnnotationEditorType.NONE,
        // 보기만일 때는 양식 칸도 글자로만 (눌러서 고칠 수 없게 → "저장 안 됨"이 뜨지 않음)
        annotationMode: readOnly ? AnnotationMode.ENABLE : AnnotationMode.ENABLE_FORMS,
      });
      linkService.setViewer(viewer);
      viewerRef.current = viewer;
      eventBus.on('pagesinit', () => {
        viewer.currentScaleValue = 'page-width';
      });
      // 칸을 나누거나 너비를 바꾸면 다시 쪽 너비에 맞춤
      resizeObserver = new ResizeObserver(() => {
        if (fitRef.current && viewer.pdfDocument && containerRef.current?.clientWidth) viewer.currentScaleValue = 'page-width'; // 숨긴 탭(너비 0)은 건너뜀
      });
      resizeObserver.observe(containerRef.current);
      eventBus.on('pagechanging', (e) => setPages((p) => ({ ...p, now: e.pageNumber })));
      task = pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
      const doc = await task.promise;
      if (cancelled) return doc.destroy();
      docRef.current = doc;
      if (!readOnly) doc.annotationStorage.onSetModified = () => onDirty();
      viewer.setDocument(doc);
      linkService.setDocument(doc);
      setPages({ now: 1, total: doc.numPages });
    })().catch((err) => !cancelled && setError(`이 PDF 를 열지 못했어요. (${err?.message ?? err})`));
    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      task?.destroy();
      docRef.current = null;
      viewerRef.current = null;
    };
  }, [blob, readOnly, onDirty]);

  useEffect(() => {
    saverRef.current = async () => {
      const doc = docRef.current;
      if (!doc) return null;
      return new Blob([await doc.saveDocument()], { type: 'application/pdf' });
    };
    return () => {
      saverRef.current = null;
    };
  }, [saverRef]);

  const pickMode = (next) => {
    const viewer = viewerRef.current;
    if (!viewer?.pdfDocument) return; // 아직 다 열리지 않음
    try {
      viewer.annotationEditorMode = { mode: next };
      setMode(next);
    } catch (err) {
      console.error('[pdf mode]', err);
    }
  };
  const zoom = (factor) => {
    const viewer = viewerRef.current;
    fitRef.current = false;
    if (viewer) viewer.currentScale = Math.min(4, Math.max(0.25, viewer.currentScale * factor));
  };

  return (
    <div className="pdf-editor">
      <div className="pdf-toolbar">
        {!readOnly &&
          MODES.map((m) => (
            <button key={m.mode} type="button" className={mode === m.mode ? 'active' : ''} aria-pressed={mode === m.mode} disabled={!pages.total} onClick={() => pickMode(m.mode)}>
              {m.label}
            </button>
          ))}
        <span className="pdf-spacer" />
        <button type="button" onClick={() => zoom(1 / 1.2)} aria-label="작게">－</button>
        <button type="button" onClick={() => zoom(1.2)} aria-label="크게">＋</button>
        <span className="muted">{pages.total ? `${pages.now} / ${pages.total}쪽` : ''}</span>
      </div>
      {error && <p className="form-error viewer-message">{error}</p>}
      <div className="pdf-stage">
        <div ref={containerRef} className="pdf-container">
          <div className="pdfViewer" />
        </div>
      </div>
    </div>
  );
}
