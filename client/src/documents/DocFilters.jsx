import { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopover } from '../components/common/usePopover.js';
import DatePicker from '../components/common/DatePicker.jsx';
import { todayKey, shiftDay } from '../workspace/demoData.js';
import { useDocOrgs, STATUSES, WITHDRAWN, md } from './docStore.js';
import './documents.css'; // .dcf-* (걸러내기 작은 창) — 결재 화면에서도 씀

// 공문 목록 머리줄 걸러내기: 상대 기관 · 상태 · 일자 — 머리줄 칸을 누르면 작은 창 (자리 · 닫기는 usePopover)
//   OrgFilter    value '' | '기관 이름', onChange
//   StatusFilter value ['접수', …], onChange (여러 개)
//   DateFilter   value { from, to, label } | null, onChange
//   FilterChips  걸어 둔 조건을 칩으로 (✕ 로 하나씩 풀기)
const ALL_STATUSES = [...STATUSES.in, ...STATUSES.out, WITHDRAWN];
const caret = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

// className: 버튼 모양 (공문 머리줄 'dc-th', 결재 걸러내기 줄 'ap-fbtn')
export function HeadButton({ p, label, active, end = false, className = 'dc-th' }) {
  return (
    <button ref={p.btn} type="button" className={`${className} ${active ? 'on' : ''} ${p.open ? 'open' : ''} ${end ? 'end' : ''}`} onClick={p.toggle} aria-haspopup="dialog" aria-expanded={p.open}>
      {label}
      {active && <i className="dc-th-dot" aria-hidden="true" />}
      {caret}
    </button>
  );
}

export function OrgFilter({ value, onChange, dir }) {
  const p = usePopover({ width: 260, height: 340 });
  const orgs = useDocOrgs(dir);
  const [q, setQ] = useState('');
  const list = orgs.filter((o) => !q.trim() || o.org.includes(q.trim()));
  const pick = (org) => {
    onChange(org);
    p.close();
  };
  return (
    <>
      <HeadButton p={p} label="상대 기관" active={Boolean(value)} />
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="dcf-pop" role="dialog" aria-label="상대 기관으로 걸러내기" style={p.style}>
            <input className="dcf-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="기관 이름 찾기" autoFocus />
            <ul className="dcf-list">
              <li>
                <button type="button" className={!value ? 'on' : ''} onClick={() => pick('')}>
                  모든 기관
                </button>
              </li>
              {list.map((o) => (
                <li key={o.org}>
                  <button type="button" className={value === o.org ? 'on' : ''} onClick={() => pick(o.org)}>
                    <span>{o.org}</span>
                    <small>{o.n}</small>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="dcf-none">찾는 기관이 없어요</li>}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}

export function StatusFilter({ value, onChange, dir }) {
  const p = usePopover({ width: 200, height: 300 });
  const options = dir ? [...STATUSES[dir], WITHDRAWN] : ALL_STATUSES;
  const toggle = (st) => onChange(value.includes(st) ? value.filter((x) => x !== st) : [...value, st]);
  return (
    <>
      <HeadButton p={p} label="상태" active={value.length > 0} />
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="dcf-pop" role="dialog" aria-label="상태로 걸러내기" style={p.style}>
            <ul className="dcf-list">
              {options.map((st) => (
                <li key={st}>
                  <label className="dcf-check">
                    <input type="checkbox" checked={value.includes(st)} onChange={() => toggle(st)} />
                    <span className={`dc-status s-${st}`}>{st}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="dcf-foot">
              <button type="button" onClick={() => onChange([])} disabled={!value.length}>
                모두 풀기
              </button>
              <button type="button" className="primary" onClick={p.close}>
                닫기
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// 일자 빠른 고르기
function presets() {
  const t = todayKey();
  const [y, m, d] = t.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  const monday = shiftDay(t, dow === 0 ? -6 : 1 - dow);
  return [
    { label: '오늘', from: t, to: t },
    { label: '이번 주', from: monday, to: t },
    { label: '이번 달', from: `${t.slice(0, 7)}-01`, to: t },
    { label: '최근 30일', from: shiftDay(t, -29), to: t },
  ];
}

export function DateFilter({ value, onChange, label = '일자', className }) {
  const p = usePopover({ width: 280, height: 320 });
  const [from, setFrom] = useState(value?.from ?? '');
  const [to, setTo] = useState(value?.to ?? '');
  const apply = (v) => {
    onChange(v);
    p.close();
  };
  return (
    <>
      <HeadButton p={p} label={label} active={Boolean(value)} end={!className} className={className} />
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="dcf-pop" role="dialog" aria-label={`${label}로 걸러내기`} style={{ ...p.style, maxHeight: undefined }}>
            <div className="dcf-presets">
              {presets().map((x) => (
                <button key={x.label} type="button" className={value?.label === x.label ? 'on' : ''} onClick={() => apply(x)}>
                  {x.label}
                </button>
              ))}
            </div>
            <div className="dcf-range">
              <span>직접 고르기</span>
              <DatePicker value={from} onChange={setFrom} allowEmpty placeholder="시작일" ariaLabel="시작일" />
              <DatePicker value={to} onChange={setTo} min={from} allowEmpty placeholder="끝일" ariaLabel="끝일" />
            </div>
            <div className="dcf-foot">
              <button type="button" onClick={() => apply(null)} disabled={!value}>
                풀기
              </button>
              <button type="button" className="primary" disabled={!from && !to} onClick={() => apply({ from, to, label: `${from ? md(from) : '처음'} – ${to ? md(to) : '오늘'}` })}>
                적용
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// 걸어 둔 조건 칩: [새솔시 ✕] [상태: 접수 외 1 ✕] [이번 주 ✕]
export function FilterChips({ org, statuses, range, onOrg, onStatuses, onRange }) {
  if (!org && !statuses.length && !range) return null;
  const chip = (key, text, onClear) => (
    <button key={key} type="button" className="dcf-chip" onClick={onClear} aria-label={`${text} 걸러내기 풀기`}>
      {text}
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
  return (
    <div className="dcf-chips">
      {org && chip('org', org, () => onOrg(''))}
      {statuses.length > 0 && chip('st', `상태: ${statuses[0]}${statuses.length > 1 ? ` 외 ${statuses.length - 1}` : ''}`, () => onStatuses([]))}
      {range && chip('date', range.label, () => onRange(null))}
    </div>
  );
}
