import { useEffect, useRef, useState } from 'react';
import FilerobotImageEditor, { TABS, TOOLS } from 'react-filerobot-image-editor';
import { StyleSheetManager } from 'styled-components';
import isPropValid from '@emotion/is-prop-valid';
import PictureViewer from './PictureViewer.jsx';

// 사진(png·jpg·webp): Filerobot Image Editor (MIT) — 자르기·회전·밝기·필터·글자/도형·크기
// 저장은 원래와 같은 형식으로 (jpg 는 jpg 로)
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// 움직이는 그림(APNG·움직이는 webp)인지: 편집기는 첫 장면만 다루므로 저장하면 움직임이 사라짐 → 보기만
async function isAnimated(blob, ext) {
  const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (ext === 'png') {
    const actl = text.indexOf('acTL');
    return actl > 0 && (text.indexOf('IDAT') < 0 || actl < text.indexOf('IDAT'));
  }
  if (ext === 'webp') return text.slice(0, 4) === 'RIFF' && text.includes('ANIM');
  return false;
}

// 편집기 라이브러리가 화면 꾸미기용 값(isPhoneScreen 등)을 HTML 태그에까지 넘겨 콘솔 경고가 나던 것 →
// 진짜 HTML 속성만 태그로 넘긴다 (꾸미기에는 그대로 쓰임, styled-components 6 권장 방식)
const forwardProp = (prop, target) => (typeof target === 'string' ? isPropValid(prop) : true);

export default function ImageEditor({ blob, file, readOnly, saverRef, onDirty }) {
  const [loaded, setLoaded] = useState({ image: null, animated: false, error: '' }); // 다 읽은 <img> (편집기에 넘김)
  const getImgRef = useRef(null);
  const ext = (/\.([^.]+)$/.exec(file.name)?.[1] ?? 'png').toLowerCase();
  const mime = TYPES[ext] ?? 'image/png';

  useEffect(() => {
    if (readOnly) return undefined;
    let cancelled = false;
    const url = URL.createObjectURL(new Blob([blob], { type: mime }));
    const img = new Image();
    img.onload = async () => {
      const animated = await isAnimated(blob, ext).catch(() => false);
      if (!cancelled) setLoaded({ image: img, animated, error: '' });
    };
    img.onerror = () => !cancelled && setLoaded({ image: null, animated: false, error: '이 사진을 읽지 못했어요. 파일이 깨졌거나 다른 형식일 수 있어요. ⬇ 내려받기로 받아 주세요.' });
    img.src = url;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [blob, readOnly, mime, ext]);

  useEffect(() => {
    saverRef.current = async () => {
      const get = getImgRef.current;
      if (!get) return null;
      const { imageData, hideLoadingSpinner } = get({ name: file.name.replace(/\.[^.]+$/, ''), extension: ext === 'jpg' ? 'jpeg' : ext, quality: 0.95 }, 1, false);
      hideLoadingSpinner?.();
      const out = imageData.imageCanvas
        ? await new Promise((resolve) => imageData.imageCanvas.toBlob(resolve, mime, 0.95)) // 저장할 때마다 다시 압축되므로 화질 높게
        : imageData.imageBase64
          ? await (await fetch(imageData.imageBase64)).blob()
          : null;
      // 브라우저가 그 형식으로 못 만들면(예: 사파리의 webp) 다른 형식(png)으로 돌려줌 → 이름과 내용이 달라지지 않게 막음
      if (out && out.type !== mime) throw new Error(`이 브라우저는 ${ext} 형식으로 저장할 수 없어요. 크롬에서 저장해 주세요.`);
      return out;
    };
    return () => {
      saverRef.current = null;
    };
  }, [saverRef, file.name, ext, mime]);

  if (readOnly) return <PictureViewer blob={blob} file={file} />;
  if (loaded.error) return <p className="form-error viewer-message">{loaded.error}</p>;
  if (!loaded.image) return <p className="muted viewer-message">사진을 읽는 중…</p>;
  if (loaded.animated) {
    return (
      <>
        <p className="viewer-banner">움직이는 그림이라 보기만 돼요. (편집기로 저장하면 움직임이 사라져요)</p>
        <PictureViewer blob={blob} file={file} />
      </>
    );
  }
  return (
    <div className="image-editor">
      <StyleSheetManager shouldForwardProp={forwardProp}>
        <FilerobotImageEditor
          source={loaded.image}
          getCurrentImgDataFnRef={getImgRef}
          onModify={onDirty}
          removeSaveButton
          useAiTab={false}
          useCloudimage={false}
          tabsIds={[TABS.ADJUST, TABS.FINETUNE, TABS.FILTERS, TABS.ANNOTATE, TABS.RESIZE]}
          defaultTabId={TABS.ADJUST}
          defaultToolId={TOOLS.CROP}
          savingPixelRatio={1}
          previewPixelRatio={window.devicePixelRatio || 1}
          avoidChangesNotSavedAlertOnLeave
          observePluginContainerSize
        />
      </StyleSheetManager>
    </div>
  );
}
