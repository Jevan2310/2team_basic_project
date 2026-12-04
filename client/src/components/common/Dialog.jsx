import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap, useRestoreFocus } from './useKeyboardA11y.js';
import { Glyph } from '../drive/DriveIcon.jsx';

// 가운데 뜨는 창. 바깥을 누르거나 Esc 를 누르면 닫힌다.
// body 바로 아래에 그려서, 채팅 팝업 안에서 열어도 팝업에 갇히지 않고 화면 맨 위에 뜬다.
export default function Dialog({ title, onClose, children, wide = false, className = '' }) {
  const boxRef = useRef(null);
  useRestoreFocus();
  useFocusTrap(boxRef);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={boxRef}
        tabIndex={-1}
        className={`dialog ${wide ? 'dialog-wide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="닫기">
            <Glyph name="close" size={20} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
