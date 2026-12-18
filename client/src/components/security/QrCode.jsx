import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

// QR 코드 그림 (SVG). 글자를 칸(검정 · 흰색)으로 바꾸는 계산만 라이브러리로, 그리기는 여기서.
// 다크 모드에서도 휴대폰 카메라가 잘 읽게 바탕은 항상 흰색
export default function QrCode({ text, size = 200, label }) {
  const { count, path } = useMemo(() => {
    const qr = qrcode(0, 'M'); // 0 = 글자 길이에 맞춰 크기 자동, M = 15% 정도 가려져도 읽힘
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { count: n, path: d };
  }, [text]);
  const margin = 4; // QR 규칙상 바깥 여백 4칸
  const full = count + margin * 2;
  return (
    <svg className="qr-code" width={size} height={size} viewBox={`${-margin} ${-margin} ${full} ${full}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-margin} y={-margin} width={full} height={full} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
