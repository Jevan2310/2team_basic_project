import { useEffect, useRef, useState } from 'react';
import { init } from 'pptx-preview';

// PPT(pptx): 보기만 (pptx-preview — npm 패키지는 상업 사용 무료, 소스는 비공개)
// 이 라이브러리는 PPT 를 하나 새로 그릴 때 이미 열린 다른 PPT 의 차트를 지운다 (라이브러리 안의 공용 알림)
// → 몇 번째로 그렸는지 세어 두고, 다른 PPT 가 그 뒤에 그려졌으면 이 탭이 다시 보일 때 새로 그린다
let renderCount = 0;

export default function PptxViewer({ blob, visible = true }) {
  const boxRef = useRef(null);
  const myRenderRef = useRef(0);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0); // 바꾸면 다시 그림

  useEffect(() => {
    if (visible && myRenderRef.current && myRenderRef.current !== renderCount) {
      const id = requestAnimationFrame(() => setRound((r) => r + 1));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [visible]);

  useEffect(() => {
    const box = boxRef.current;
    let cancelled = false;
    const width = Math.min(960, box.clientWidth - 32 || 960);
    const previewer = init(box, { width, height: Math.round((width * 9) / 16) });
    renderCount += 1;
    myRenderRef.current = renderCount;
    blob
      .arrayBuffer()
      .then((buf) => previewer.preview(buf))
      .catch((err) => !cancelled && setError(`이 발표 자료를 그리지 못했어요. (${err?.message ?? err})`));
    return () => {
      cancelled = true;
      try {
        previewer.destroy();
      } catch {
        // 다 그리기 전에 닫힘
      }
      box.replaceChildren();
    };
  }, [blob, round]);

  return (
    <div className="doc-viewer">
      {error && <p className="form-error viewer-message">{error}</p>}
      <div ref={boxRef} className="pptx-box" />
    </div>
  );
}
