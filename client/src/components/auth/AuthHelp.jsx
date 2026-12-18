import { createPortal } from 'react-dom';
import { usePopover } from '../common/usePopover.js';

// 로그인 화면의 흐린 ? 도움말 (2026-12-17 "로그인 유지" 옆에서 시작 → 2026-12-18 2차 인증의 "이 브라우저 기억하기"에도 같이 씀)
// 누르면 설명이 뜨고, 바깥을 누르거나 Esc 면 닫힘 (usePopover). 마우스를 올려야 뜨는 title 과 달리 휴대폰에서도 보임
// 체크박스 <label> 밖에 둔다: 안에 두면 ? 를 눌러도 체크가 같이 바뀜
// width 300: 설명을 문장 단위로 줄을 나눠 넣는데(br), 한 문장이 한 줄에 들어가는 폭 (좁은 휴대폰도 300 + 양쪽 8 이면 들어감)
// label: 화면 읽기 프로그램용 이름 ("로그인 유지 설명" 등), children: 설명 글
export default function AuthHelp({ label, children, width = 300, height = 150 }) {
  const p = usePopover({ width, height });
  return (
    <>
      <button ref={p.btn} type="button" className={`auth-help ${p.open ? 'open' : ''}`} onClick={p.toggle} aria-label={label} aria-expanded={p.open}>
        ?
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="auth-help-pop" role="tooltip" style={{ ...p.style, maxHeight: undefined }}>
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
