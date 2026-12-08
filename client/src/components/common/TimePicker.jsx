import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// 시간 고르기 (브라우저 기본 시간 선택기 대신) — 버튼을 누르면 30분 단위 목록이 아래에 뜸
//   value 'HH:MM' | '' · onChange('HH:MM' | '')
//   from: 끝 시각을 고를 때 시작 시각 → 그 뒤 시각만, "(1시간)"처럼 걸리는 시간도 보여 줌
//   allowEmpty: 맨 위에 "없음" (끝 시각처럼 비워 둘 수 있을 때), placeholder: 비었을 때 글자
// 목록은 화면에 고정(position: fixed)으로 띄워서, 스크롤되는 창 안에서도 잘리지 않음. 밑에 자리가 없으면 위로
// 키보드: ↑↓ 로 움직이고 Enter, Esc 는 목록만 닫음 (바깥 창은 그대로)
const STEP = 30;
const toMin = (t) => (t && /^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
const toHM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function timeLabel(t) {
  const m = toMin(t);
  if (m === null) return '';
  const h = Math.floor(m / 60);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')}`;
}

const lengthLabel = (min) => {
  if (min < 60) return `${min}분`;
  const h = min / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}시간`;
};

export default function TimePicker({ value, onChange, from = null, allowEmpty = false, placeholder = '시간', ariaLabel, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);

  const start = toMin(from);
  const options = [];
  for (let m = start === null ? 0 : start + STEP; m < 24 * 60; m += STEP) options.push(toHM(m));
  const cur = toMin(value);
  if (cur !== null && !options.includes(value) && (start === null || cur > start)) {
    options.push(value);
    options.sort();
  }

  // 목록 자리: 버튼 바로 아래 (모자라면 위)
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const height = Math.min(264, window.innerHeight - 24);
    const below = window.innerHeight - r.bottom - 8;
    const top = below >= height || below >= r.top ? r.bottom + 6 : Math.max(8, r.top - height - 6);
    setPos({ top, left: Math.min(r.left, window.innerWidth - Math.max(r.width, 168) - 8), width: Math.max(r.width, start === null ? 148 : 188), maxHeight: height });
  }, [open, start]);

  // 열리면 고른 시각(없으면 오전 9시쯤)이 가운데 오게, 그 줄에 포커스
  useEffect(() => {
    if (!open || !pos || !list.current) return;
    const target = list.current.querySelector('[aria-selected="true"]') ?? list.current.querySelector('[data-t="09:00"]') ?? list.current.querySelector('button');
    if (!target) return;
    list.current.scrollTop = target.offsetTop - list.current.clientHeight / 2 + target.offsetHeight / 2; // 목록 안에서만 (바깥 창은 움직이지 않게)
    target.focus({ preventScroll: true });
  }, [open, pos]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (list.current?.contains(e.target) || btn.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation(); // 바깥 창(Dialog)까지 닫히지 않게
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onScroll = (e) => {
      if (!list.current?.contains(e.target)) setOpen(false); // 바깥이 스크롤되면 자리가 어긋나니 닫기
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

  const pick = (t) => {
    onChange(t);
    setOpen(false);
    btn.current?.focus();
  };

  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...list.current.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`tpick-btn ${open ? 'open' : ''} ${value ? '' : 'empty'}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
      >
        {value ? timeLabel(value) : placeholder}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && pos && (
        <div ref={list} className="tpick-list" role="listbox" aria-label={ariaLabel} style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }} onKeyDown={onListKey}>
          {allowEmpty && (
            <button type="button" role="option" aria-selected={!value} className="tpick-none" onClick={() => pick('')}>
              없음
            </button>
          )}
          {options.map((t) => (
            <button key={t} type="button" role="option" data-t={t} aria-selected={t === value} onClick={() => pick(t)}>
              {timeLabel(t)}
              {start !== null && <small>{lengthLabel(toMin(t) - start)}</small>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
