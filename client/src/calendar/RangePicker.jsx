import { useEffect, useRef, useState } from 'react';
import { Wheel } from './MonthPicker.jsx';
import { daysBetween, rangeText } from './useRangeEvents.js';

// 일정 검색 기간 고르기: [시작 | 끝] 을 바꿔 가며 연·월·일 휠로 고르고 [적용]
// value: { from, to } ('YYYY-MM-DD'), maxDays: 고를 수 있는 가장 긴 기간, defaultRange: [처음대로] 누르면 돌아갈 기간
// Esc·바깥 누르면 닫힘 (돋보기 버튼 .tt-cal-search-btn 은 바깥으로 치지 않음: 그 버튼이 열고 닫는다)
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();

export default function RangePicker({ value, today, maxDays, defaultRange, onApply, onClose }) {
  const box = useRef(null);
  const [tab, setTab] = useState('from');
  const [range, setRange] = useState(value);
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 11 }, (_, i) => thisYear - 5 + i).map((y) => ({ value: y, label: `${y}년` }));
  const months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1}월` }));

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => {
      if (box.current && !box.current.contains(e.target) && !e.target.closest?.('.tt-cal-search-btn')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);

  const [y, m, d] = range[tab].split('-').map(Number);
  const dayCount = lastDay(y, m);
  const days = Array.from({ length: dayCount }, (_, i) => ({ value: i + 1, label: `${i + 1}일` }));
  // 연·월을 바꿔 그달에 없는 날이 되면 그달 마지막 날로
  const set = (ny, nm, nd) => setRange((r) => ({ ...r, [tab]: `${ny}-${pad(nm)}-${pad(Math.min(nd, lastDay(ny, nm)))}` }));

  const span = daysBetween(range.from, range.to);
  const problem = span < 0 ? '끝 날짜가 시작 날짜보다 앞이에요.' : span > maxDays ? `기간은 ${maxDays === 366 ? '1년' : `${maxDays}일`}까지 고를 수 있어요.` : null;

  return (
    <div ref={box} className="tt-rangepick" role="dialog" aria-label="검색 기간 고르기">
      <div className="tt-rp-tabs" role="tablist">
        {[
          ['from', '시작'],
          ['to', '끝'],
        ].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <small>{label}</small>
            {rangeText(range[k])}
          </button>
        ))}
      </div>
      {/* 탭을 바꾸면 휠을 새로 그려 그 날짜가 가운데 오게. 일 휠은 그달 날 수가 바뀔 때도 */}
      <div className="tt-wheels three">
        <span className="tt-wheel-band" aria-hidden="true" />
        <Wheel key={`${tab}y`} items={years} index={Math.max(0, years.findIndex((it) => it.value === y))} onIndex={(i) => set(years[i].value, m, d)} label="연도" />
        <Wheel key={`${tab}m`} items={months} index={m - 1} onIndex={(i) => set(y, i + 1, d)} label="월" />
        <Wheel key={`${tab}d${dayCount}`} items={days} index={Math.min(d, dayCount) - 1} onIndex={(i) => set(y, m, i + 1)} label="일" />
      </div>
      {problem && (
        <p className="tt-rp-error" role="alert">
          {problem}
        </p>
      )}
      <div className="tt-rp-foot">
        <button type="button" className="tt-rp-reset" onClick={() => setRange(defaultRange)}>
          처음대로
        </button>
        <button
          type="button"
          className="tt-rp-go"
          disabled={Boolean(problem)}
          onClick={() => {
            onApply(range);
            onClose();
          }}
        >
          적용
        </button>
      </div>
    </div>
  );
}
