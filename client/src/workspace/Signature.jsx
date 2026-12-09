import { useRef, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { downloadSignature } from './approvalPdf.js';
import './approval.css';

// 수기 서명: 마우스·터치·펜으로 그리고, 투명 배경 PNG(data URL)로 저장한다.
// 저장한 서명은 서버(user_signatures)에 두고, 결재할 때 그 순간의 이미지를 서버가 문서 이력에 복사한다.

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
    <div className={`sig-pad ${empty ? 'is-empty' : ''}`}>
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
      {/* 서명 기준선 · 안내 글 (그리기 시작하면 사라짐) · 지우기 (그렸을 때만) */}
      <span className="sig-baseline" aria-hidden="true">×</span>
      {empty && <span className="sig-hint" aria-hidden="true">여기에 서명해 주세요</span>}
      {!empty && (
        <button type="button" className="sig-clear" onClick={clear}>
          지우기
        </button>
      )}
    </div>
  );
}

// 투명 배경이 보이게 체크무늬 위에 서명 보여 주기
export function SignatureImage({ src, alt = '서명', small = false }) {
  return <img className={`sig-img${small ? ' small' : ''}`} src={src} alt={alt} />;
}

// "내 서명" 창: 지금 보는 사람 본인의 서명만 보고 · 내려받고 · 바꾸고 · 지운다
//   한 번 등록하면 승인 · 전결할 때마다 자동으로 들어간다 (서버 user_signatures, 결재할 때 그 순간 이미지를 이력에 복사)
export function SignatureDialog({ current, onSave, onClose }) {
  const [drawing, setDrawing] = useState(!current);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');

  const [busy, setBusy] = useState(false);
  // 저장이 된 뒤에만 그리는 칸을 닫음 (실패하면 그린 서명이 그대로 남아 다시 누를 수 있게)
  const save = async () => {
    if (!draft) return setError('먼저 서명을 그려 주세요.');
    setBusy(true);
    const ok = await onSave(draft);
    setBusy(false);
    if (ok === false) return setError('서명을 등록하지 못했어요. 다시 눌러 주세요.');
    setDrawing(false);
    setDraft(null);
    setError('');
  };
  const cancelDraw = () => {
    setDrawing(false);
    setDraft(null);
    setError('');
  };

  return (
    <Dialog title="내 서명" onClose={onClose} className="sig-dialog-box">
      <div className="sig-dialog">
        <p className="sig-lead">한 번 등록하면 승인 · 전결할 때마다 자동으로 들어가요. 바꾸거나 지워도 이미 결재한 문서의 서명은 그대로예요.</p>
        {/* 서명이 없으면(처음 · 지운 뒤) 바로 그리는 칸 */}
        {drawing || !current ? (
          <>
            <SignaturePad
              onChange={(d) => {
                setDraft(d);
                setError('');
              }}
            />
            {error && <p className="form-error">{error}</p>}
            <div className="sig-foot">
              {current && (
                <button type="button" className="ap-btn ghost" onClick={cancelDraw} disabled={busy}>
                  취소
                </button>
              )}
              <button type="button" className="ap-btn primary" onClick={save} disabled={busy}>
                {current ? '이 서명으로 바꾸기' : '서명 등록'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sig-saved">
              <span className="sig-saved-label">
                <i aria-hidden="true" />
                등록된 서명
              </span>
              <img className="sig-saved-img" src={current} alt="등록된 내 서명" />
            </div>
            <div className="sig-foot">
              <button type="button" className="ap-btn ghost danger-text sig-remove" onClick={() => onSave(null)}>
                지우기
              </button>
              <button type="button" className="ap-btn ghost" onClick={() => downloadSignature('내 서명', current)}>
                PNG 저장
              </button>
              <button type="button" className="ap-btn" onClick={() => setDrawing(true)}>
                다시 그리기
              </button>
              <button type="button" className="ap-btn primary" onClick={onClose}>
                확인
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
