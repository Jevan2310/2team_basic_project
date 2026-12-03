import { useRef, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { downloadSignature } from './approvalPdf.js';

// 수기 서명 (시연): 마우스·터치·펜으로 그리고, 투명 배경 PNG(data URL)로 저장한다.
// 저장한 서명은 state.signatures[이름] 에 두고, 결재할 때 그 순간의 이미지를 문서 이력에 복사한다.

const PAD_W = 600; // 그림 크기 (화면에서는 줄여 보임)
const PAD_H = 220;

// 서명 그리는 칸. onChange(dataUrl | null): 한 획을 끝낼 때마다 지금 그림 (비었으면 null)
export function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  const point = (e) => {
    const c = canvasRef.current;
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height];
  };
  const down = (e) => {
    e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    try {
      canvasRef.current.setPointerCapture(e.pointerId); // 칸 밖으로 나가도 획이 이어지게 (안 되는 환경이면 그냥 그린다)
    } catch {
      /* 무시 */
    }
    drawing.current = true;
    const [x, y] = point(e);
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1); // 점만 찍어도 보이게
    ctx.stroke();
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext('2d');
    const [x, y] = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(canvasRef.current.toDataURL('image/png'));
  };
  const clear = () => {
    canvasRef.current.getContext('2d').clearRect(0, 0, PAD_W, PAD_H);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className="sig-pad">
      <canvas
        ref={canvasRef}
        width={PAD_W}
        height={PAD_H}
        className="sig-canvas"
        aria-label="서명 그리는 칸"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <div className="sig-pad-bar">
        <span className="muted">{empty ? '여기에 마우스나 손가락으로 서명해 주세요' : '다시 그리려면 지우기'}</span>
        <button type="button" onClick={clear} disabled={empty}>지우기</button>
      </div>
    </div>
  );
}

// 투명 배경이 보이게 체크무늬 위에 서명 보여 주기
export function SignatureImage({ src, alt = '서명', small = false }) {
  return <img className={`sig-img${small ? ' small' : ''}`} src={src} alt={alt} />;
}

// "내 서명" 창: 지금 보는 사람 본인의 서명만 보고·내려받고·바꾸고·지운다
export function SignatureDialog({ name, current, onSave, onClose }) {
  const [drawing, setDrawing] = useState(!current);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');

  const save = () => {
    if (!draft) return setError('빈 서명은 저장할 수 없어요. 먼저 서명을 그려 주세요.');
    onSave(draft);
    setDrawing(false);
    setDraft(null);
    setError('');
  };

  return (
    <Dialog title={`✒️ ${name} 서명`} onClose={onClose} wide>
      <div className="dialog-form sig-dialog">
        <p className="muted composer-hint">
          결재할 때 이 서명을 쓰면, 그 순간의 이미지가 문서에 함께 남아요. 나중에 서명을 바꾸거나 지워도 이미 결재한 문서의 서명은 그대로예요. <span className="tt-proto">시연</span>
        </p>
        {current && !drawing && (
          <>
            <SignatureImage src={current} alt={`${name} 저장된 서명`} />
            <div className="dialog-buttons">
              <button type="button" onClick={() => onSave(null)}>삭제</button>
              <button type="button" onClick={() => downloadSignature(name, current)}>PNG 내려받기</button>
              <button type="button" className="primary" onClick={() => setDrawing(true)}>다시 그리기</button>
            </div>
          </>
        )}
        {!current && !drawing && <p className="muted">저장된 서명이 없어요.</p>}
        {drawing && (
          <>
            <SignaturePad onChange={(d) => { setDraft(d); setError(''); }} />
            {error && <p className="form-error">{error}</p>}
            <div className="dialog-buttons">
              {current && <button type="button" onClick={() => { setDrawing(false); setDraft(null); setError(''); }}>취소</button>}
              <button type="button" className="primary" onClick={save}>서명 저장</button>
            </div>
          </>
        )}
        {!drawing && (
          <div className="dialog-buttons">
            {!current && <button type="button" className="primary" onClick={() => setDrawing(true)}>서명 그리기</button>}
            <button type="button" onClick={onClose}>닫기</button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
