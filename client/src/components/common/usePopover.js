import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// 버튼 아래에 뜨는 작은 창 (날짜·시간 고르기) 도우미
//   const p = usePopover({ width, height });  <button ref={p.btn} onClick={p.toggle}> … {p.open && p.pos && createPortal(<div ref={p.pop} style={p.style}>…, document.body)}
// - 화면 맨 위층(body)에 고정 위치로 띄움 → 스크롤되는 창에 잘리지 않고, <label> 안에 있어도 누를 때 버튼이 다시 눌리지 않음
// - 버튼 아래(자리가 모자라면 위), 화면 오른쪽 끝을 넘지 않게
// - 바깥을 누르거나 바깥이 스크롤되면 닫힘, Esc 는 이 창만 닫음 (바깥 Dialog 는 그대로)
// align: 'start' 버튼 왼쪽 끝에 맞춤(기본) · 'end' 버튼 오른쪽 끝에 맞춤. pos.above: 버튼 위로 열림 (말풍선 꼬리 방향용)
export function usePopover({ width = 240, height = 300, align = 'start' } = {}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const pop = useRef(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = Math.min(height, window.innerHeight - 24);
    const w = Math.max(r.width, width);
    const below = window.innerHeight - r.bottom - 8;
    const top = below >= h || below >= r.top ? r.bottom + 6 : Math.max(8, r.top - h - 6);
    const start = align === 'end' ? r.right - w : r.left;
    setPos({ top, left: Math.max(8, Math.min(start, window.innerWidth - w - 8)), width: w, maxHeight: h, above: top < r.top });
  }, [open, width, height, align]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (pop.current?.contains(e.target) || btn.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // 바깥 창(Dialog)까지 닫히지 않게
      setOpen(false);
      btn.current?.focus();
    };
    const onScroll = (e) => {
      if (!pop.current?.contains(e.target)) setOpen(false); // 바깥이 움직이면 자리가 어긋나니 닫기
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  const toggle = () => setOpen((o) => !o);
  const style = pos ? { top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight } : undefined;
  return { open, pos, btn, pop, close, toggle, style };
}
