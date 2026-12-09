import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { usePopover } from './usePopover.js';

// 시간 고르기 (브라우저 기본 시간 선택기 대신) — 버튼을 누르면 30분 단위 목록이 아래에 뜸
//   value 'HH:MM' | '' · onChange('HH:MM' | '')
//   from: 끝 시각을 고를 때 시작 시각 → 그 뒤 시각만, "(1시간)"처럼 걸리는 시간도 보여 줌
//   allowEmpty: 맨 위에 "없음" (끝 시각처럼 비워 둘 수 있을 때), placeholder: 비었을 때 글자
//   min·max: 고를 수 있는 시각 범위 'HH:MM' (회의실 08:00~20:00 등, max 는 포함)
// 키보드: ↑↓ 로 움직이고 Enter, Esc 는 목록만 닫음 (바깥 창은 그대로). 자리·닫기는 usePopover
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

export default function TimePicker({ value, onChange, from = null, min = null, max = null, allowEmpty = false, placeholder = '시간', ariaLabel, disabled = false }) {
  const start = toMin(from);
  const lo = Math.max(toMin(min) ?? 0, start === null ? 0 : start + STEP);
  const hi = toMin(max) ?? 24 * 60 - STEP;
  const p = usePopover({ width: start === null ? 148 : 188, height: 264 });

  const options = [];
  for (let m = lo; m <= hi && m < 24 * 60; m += STEP) options.push(toHM(m));
  const cur = toMin(value);
  if (cur !== null && !options.includes(value) && (start === null || cur > start)) {
    options.push(value);
    options.sort();
  }

  // 열리면 고른 시각(없으면 오전 9시쯤)이 가운데 오게, 그 줄에 포커스 (목록 안에서만 스크롤)
  useEffect(() => {
    const list = p.pop.current;
    if (!p.open || !p.pos || !list) return;
    const target = list.querySelector('[aria-selected="true"]') ?? list.querySelector('[data-t="09:00"]') ?? list.querySelector('button');
    if (!target) return;
    list.scrollTo({ top: target.offsetTop - list.clientHeight / 2 + target.offsetHeight / 2 });
    target.focus({ preventScroll: true });
  }, [p.open, p.pos, p.pop]);

  const pick = (t) => {
    onChange(t);
    p.close();
  };

  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...p.pop.current.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  return (
    <>
      <button
        ref={p.btn}
        type="button"
        className={`tpick-btn ${p.open ? 'open' : ''} ${value ? '' : 'empty'}`}
        onClick={p.toggle}
        aria-haspopup="listbox"
        aria-expanded={p.open}
        aria-label={ariaLabel}
        disabled={disabled}
      >
        {value ? timeLabel(value) : placeholder}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="tpick-list" role="listbox" aria-label={ariaLabel} style={p.style} onKeyDown={onListKey}>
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
          </div>,
          document.body,
        )}
    </>
  );
}
