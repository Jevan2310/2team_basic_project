import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopover } from '../components/common/usePopover.js';
import { useAuth } from '../auth/useAuth.js';
import { reportApi, weekTitle, weekRange, addDays, mondayOf, todayStr } from './reportStore.js';

// 주 고르기: 가운데 "12월 2주차" 를 누르면 작은 달력 (월요일부터, 한 줄 = 한 주)
//   줄을 누르면 그 주로. 앞으로 올 주는 못 고름. 내 보고: 제출한 주 ● 보라, 임시 저장 ● 노랑 (비어 있는 주가 한눈에)
//   ‹ › 로 달 넘기기, ↑↓ 로 주 옮기고 Enter. 자리·닫기(바깥·Esc)는 usePopover
//   value: 보고 있는 주 (월요일), thisWeek: 이번 주 (월요일), onChange(월요일)
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const pad = (n) => String(n).padStart(2, '0');

export default function WeekPicker({ value, thisWeek, onChange }) {
  const { token, user } = useAuth();
  const p = usePopover({ width: 300, height: 360 });
  const [view, setView] = useState(value.slice(0, 7)); // 'YYYY-MM' 보이는 달
  const [mine, setMine] = useState(() => new Map()); // week → 'submitted' | 'draft'

  // 열 때 내 최근 보고 상태를 받음 (점 표시)
  useEffect(() => {
    if (!p.open || !token || !user) return undefined;
    let alive = true;
    reportApi
      .history(token, user.id)
      .then((list) => alive && setMine(new Map(list.map((r) => [r.week, r.status]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [p.open, token, user]);

  // 열리면 고른 주에 포커스
  useEffect(() => {
    if (!p.open || !p.pos || !p.pop.current) return;
    (p.pop.current.querySelector('.wpick-row.sel') ?? p.pop.current.querySelector('.wpick-row:not(:disabled)'))?.focus({ preventScroll: true });
  }, [p.open, p.pos, p.pop, view]);

  const [vy, vm] = view.split('-').map(Number);
  const move = (n) => {
    const d = new Date(vy, vm - 1 + n, 1);
    setView(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  // 그 달 1일이 든 주부터 말일이 든 주까지
  const first = mondayOf(`${view}-01`);
  const lastDay = new Date(vy, vm, 0).getDate();
  const last = mondayOf(`${view}-${pad(lastDay)}`);
  const weeks = [];
  for (let w = first; w <= last; w = addDays(w, 7)) weeks.push(w);
  const today = todayStr();
  const canNext = `${view}-01` <= thisWeek;

  const pick = (w) => {
    onChange(w === thisWeek ? '' : w);
    p.close();
  };
  const onKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...p.pop.current.querySelectorAll('.wpick-row:not(:disabled)')];
    const i = rows.indexOf(document.activeElement);
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  const chevron = (d) => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );

  return (
    <>
      <button
        ref={p.btn}
        type="button"
        className={`rp-week wpick-btn ${p.open ? 'open' : ''}`}
        onClick={() => {
          if (!p.open) setView(addDays(value, 3).slice(0, 7)); // 그 주 목요일이 든 달로
          p.toggle();
        }}
        aria-haspopup="dialog"
        aria-expanded={p.open}
        aria-label={`${weekTitle(value)} — 달력에서 주 고르기`}
      >
        <svg className="wpick-cal" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
        <strong>{weekTitle(value)}</strong>
        <small>{weekRange(value).replace(' ~ ', ' – ')}</small>
        <span className="wpick-caret">{chevron('M6 9l6 6 6-6')}</span>
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="wpick-pop" role="dialog" aria-label="주 고르기" style={{ ...p.style, maxHeight: undefined }} onKeyDown={onKey}>
            <div className="wpick-head">
              <strong>
                {vy}년 {vm}월
              </strong>
              <button type="button" onClick={() => move(-1)} aria-label="이전 달">
                {chevron('M15 6l-6 6 6 6')}
              </button>
              <button type="button" onClick={() => move(1)} aria-label="다음 달" disabled={!canNext}>
                {chevron('M9 6l6 6-6 6')}
              </button>
            </div>
            <div className="wpick-dows" aria-hidden="true">
              {DAYS.map((d, i) => (
                <span key={d} className={i === 6 ? 'sun' : i === 5 ? 'sat' : ''}>
                  {d}
                </span>
              ))}
              <span />
            </div>
            <div className="wpick-rows">
              {weeks.map((w) => {
                const status = mine.get(w);
                const future = w > thisWeek;
                return (
                  <button
                    key={w}
                    type="button"
                    className={`wpick-row ${w === value ? 'sel' : ''} ${w === thisWeek ? 'now' : ''}`}
                    disabled={future}
                    onClick={() => pick(w)}
                    aria-label={`${weekTitle(w)} (${weekRange(w)})${status === 'submitted' ? ' 제출함' : status === 'draft' ? ' 임시 저장' : ''}`}
                    aria-pressed={w === value}
                  >
                    {Array.from({ length: 7 }, (_, i) => {
                      const d = addDays(w, i);
                      return (
                        <span key={d} className={`${d.slice(0, 7) !== view ? 'out' : ''} ${d === today ? 'today' : ''} ${i === 6 ? 'sun' : i === 5 ? 'sat' : ''}`}>
                          {Number(d.slice(8))}
                        </span>
                      );
                    })}
                    <i className={`wpick-mark ${status ?? ''}`} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className="wpick-foot">
              <span className="wpick-legend">
                <i className="wpick-mark submitted" /> 제출 <i className="wpick-mark draft" /> 임시 저장
              </span>
              <button type="button" onClick={() => pick(thisWeek)} disabled={value === thisWeek}>
                이번 주
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
