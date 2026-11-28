import { useEffect, useRef, useState } from 'react';

// svg·gif·bmp: 보기만
// - 형식은 올린 사람이 적은 값을 믿지 않고 확장자로 정한다
// - svg 는 한 번 그림(PNG)으로 바꿔서 보여 준다: svg 를 그대로 두면 "새 탭에서 이미지 열기" 때 그 안의 스크립트가 우리 사이트 권한으로 돎
//   (<img> 로 읽어 캔버스에 그리는 동안에는 스크립트가 돌지 않음)
const TYPES = { svg: 'image/svg+xml', gif: 'image/gif', bmp: 'image/bmp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

export default function PictureViewer({ blob, file }) {
  const imgRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const ext = (/\.([^.]+)$/.exec(file.name)?.[1] ?? '').toLowerCase();
    const url = URL.createObjectURL(new Blob([blob], { type: TYPES[ext] ?? 'application/octet-stream' }));
    if (ext !== 'svg') {
      imgRef.current.src = url;
      return () => URL.revokeObjectURL(url);
    }
    let cancelled = false;
    let shown = null;
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1024;
      const h = img.naturalHeight || 768;
      const scale = Math.min(2, 4096 / Math.max(w, h)); // 선명하게 2배, 너무 크면 줄임
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      try {
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((png) => {
          if (cancelled || !png || !imgRef.current) return;
          shown = URL.createObjectURL(png);
          imgRef.current.width = w;
          imgRef.current.src = shown;
        }, 'image/png');
      } catch {
        if (!cancelled) setError('이 svg 는 미리보기를 만들지 못했어요. ⬇ 내려받기로 받아 주세요.');
      }
    };
    img.onerror = () => !cancelled && setError('이 그림을 읽지 못했어요. ⬇ 내려받기로 받아 주세요.');
    img.src = url;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
      URL.revokeObjectURL(url);
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [blob, file.name]);

  return (
    <div className="picture-viewer">
      {error ? <p className="form-error viewer-message">{error}</p> : <img ref={imgRef} alt={file.name} />}
    </div>
  );
}
