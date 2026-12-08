import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopover } from './usePopover.js';
import { useHolidays } from '../../calendar/holidays.js';

// 날짜 고르기 (브라우저 기본 날짜 선택기 대신) — 버튼을 누르면 아래에 작은 달력
//   value 'YYYY-MM-DD' | '' · onChange('YYYY-MM-DD' | '')
//   min: 이 날보다 앞은 못 고름 (끝나는 날 등), allowEmpty: 아래에 "지우기"
// 달력: ‹ › 로 달 넘기기, 오늘은 동그라미 테두리, 고른 날은 채운 동그라미, 일요일·공휴일 빨강·토요일 파랑, 다른 달 날짜는 흐리게
// 자리·닫기(바깥·Esc)는 usePopover
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const todayKey = () => {
  const t = new Date();
  return keyOf(t.getFullYear(), t.getMonth() + 1, t.getDate());
};
const isKey = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// 버튼 글자: 올해면 "12. 17. (목)", 다른 해면 "2027. 1. 5. (화)"
function dateLabel(key, full = false) {
  const [y, m, d] = key.split('-').map(Number);
  const year = full || y !== new Date().getFullYear() ? `${y}. ` : '';
  return `${year}${m}. ${d}. (${DAYS[new Date(y, m - 1, d).getDay()]})`;
}

export default function DatePicker({ value, onChange, min = '', allowEmpty = false, placeholder = '날짜', ariaLabel, disabled = false }) {
  const p = usePopover({ width: 268, height: 330 });
  const holidays = useHolidays();
  const base = isKey(value) ? value : isKey(min) && min > todayKey() ? min : todayKey();
  const [view, setView] = useState(base.slice(0, 7)); // 'YYYY-MM' 보이는 달

  // 열리면 고른 날(없으면 오늘)에 포커스
  useEffect(() => {
    if (!p.open || !p.pos || !p.pop.current) return;
    (p.pop.current.querySelector('.sel') ?? p.pop.current.querySelector('.today') ?? p.pop.current.querySelector('.dpick-day:not(.out)'))?.focus({ preventScroll: true });
  }, [p.open, p.pos, p.pop]);

  const [vy, vm] = view.split('-').map(Number);
  const move = (n) => {
    const d = new Date(vy, vm - 1 + n, 1);
    setView(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const first = new Date(vy, vm - 1, 1).getDay();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(vy, vm - 1, 1 - first + i);
    return { key: keyOf(d.getFullYear(), d.getMonth() + 1, d.getDate()), day: d.getDate(), dow: d.getDay(), out: d.getMonth() !== vm - 1 };
  });
  // 마지막 줄이 모두 다음 달이면 빼기 (5주인 달은 5줄)
  const rows = cells.slice(35).every((c) => c.out) ? cells.slice(0, 35) : cells;
  const today = todayKey();

  const pick = (k) => {
    onChange(k);
    p.close();
  };

  // ←→↑↓ 로 하루·한 주씩 (달이 바뀌면 그 달로)
  const onKey = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const cur = document.activeElement?.dataset?.key;
    if (!cur) return;
    const [y, m, d] = cur.split('-').map(Number);
    const nd = new Date(y, m - 1, d + step);
    const nk = keyOf(nd.getFullYear(), nd.getMonth() + 1, nd.getDate());
    if (nk.slice(0, 7) !== view) setView(nk.slice(0, 7));
    requestAnimationFrame(() => p.pop.current?.querySelector(`[data-key="${nk}"]`)?.focus());
  };

  const chevron = (d) => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );

  return (
    <>
      <button ref={p.btn} type="button" className={`dpick-btn ${p.open ? 'open' : ''} ${value ? '' : 'empty'}`} onClick={() => {
          if (!p.open) setView(base.slice(0, 7)); // 열 때마다 고른 날(없으면 오늘)이 있는 달로
          p.toggle();
        }} aria-haspopup="dialog" aria-expanded={p.open} aria-label={ariaLabel} disabled={disabled}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
        <span className="dpick-text">{isKey(value) ? dateLabel(value) : placeholder}</span>
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="dpick-pop" role="dialog" aria-label={ariaLabel ?? '날짜 고르기'} style={{ ...p.style, maxHeight: undefined }} onKeyDown={onKey}>
            <div className="dpick-head">
              <strong>
                {vy}년 {vm}월
              </strong>
              <button type="button" onClick={() => move(-1)} aria-label="이전 달">
                {chevron('M15 6l-6 6 6 6')}
              </button>
              <button type="button" onClick={() => move(1)} aria-label="다음 달">
                {chevron('M9 6l6 6-6 6')}
              </button>
            </div>
            <div className="dpick-grid" role="grid">
              {DAYS.map((d, i) => (
                <span key={d} className={`dpick-dow ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}`}>
                  {d}
                </span>
              ))}
              {rows.map((c) => {
                const holiday = holidays.get(c.key);
                const off = Boolean(min) && c.key < min;
                return (
                  <button
                    key={c.key}
                    type="button"
                    data-key={c.key}
                    className={`dpick-day ${c.out ? 'out' : ''} ${c.key === today ? 'today' : ''} ${c.key === value ? 'sel' : ''} ${c.dow === 0 || holiday ? 'sun' : c.dow === 6 ? 'sat' : ''}`}
                    disabled={off}
                    title={holiday}
                    aria-label={`${dateLabel(c.key, true)}${holiday ? ` ${holiday}` : ''}`}
                    aria-pressed={c.key === value}
                    tabIndex={c.key === value || (!value && c.key === today) ? 0 : -1}
                    onClick={() => pick(c.key)}
                  >
                    {c.day}
                  </button>
                );
              })}
            </div>
            <div className="dpick-foot">
              {allowEmpty && value ? (
                <button type="button" onClick={() => pick('')}>
                  지우기
                </button>
              ) : (
                <span />
              )}
              <button type="button" disabled={Boolean(min) && today < min} onClick={() => pick(today)}>
                오늘
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
