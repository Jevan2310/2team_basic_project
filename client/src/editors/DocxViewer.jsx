import { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';

// 워드(docx): 보기만 (docx-preview, Apache-2.0). 브라우저에서 바로 그림
// 안전: 다른 사람이 올린 파일이므로
// - renderAltChunks: false — 문서 안에 넣은 HTML 조각을 iframe 으로 그리지 않음 (그대로 두면 열기만 해도 스크립트 실행)
// - useBase64URL: true — 그림을 data: 주소로 (blob 주소는 새 탭에서 열면 우리 사이트 권한으로 열림)
// - 그린 뒤 링크는 http·https·mailto 만 남기고 새 탭으로 (javascript: 링크 막기, 앱 화면이 이동하지 않게)
const SAFE_LINK = /^(https?:|mailto:)/i;

export default function DocxViewer({ blob }) {
  const boxRef = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const box = boxRef.current;
    let cancelled = false;
    renderAsync(blob, box, undefined, {
      inWrapper: true,
      ignoreLastRenderedPageBreak: true,
      experimental: false,
      renderAltChunks: false,
      useBase64URL: true,
    })
      .then(() => {
        if (cancelled) return;
        box.querySelectorAll('iframe, script, object, embed').forEach((el) => el.remove());
        for (const a of box.querySelectorAll('a[href]')) {
          const href = a.getAttribute('href').trim();
          if (href.startsWith('#')) continue; // 문서 안 책갈피
          if (SAFE_LINK.test(href)) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          } else {
            a.removeAttribute('href');
          }
        }
      })
      .catch((err) => !cancelled && setError(`이 문서를 그리지 못했어요. (${err.message})`));
    return () => {
      cancelled = true;
      box.replaceChildren();
    };
  }, [blob]);
  return (
    <div className="doc-viewer">
      {error && <p className="form-error viewer-message">{error}</p>}
      <div ref={boxRef} />
    </div>
  );
}
