import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/common/Icon.jsx';

// 홈 맨 위 한 줄 공지 (2026-12-21 홈 개편): 제목 없이 공지 한 줄만, 5초마다 아래에서 위로 넘어간다
//   - 마지막 다음은 첫 공지로 "이어서" 올라감 (뒤에 첫 공지를 하나 더 붙여 두고, 거기 닿으면 애니메이션 없이 0 으로)
//   - 마우스를 올리거나 키보드 포커스가 들어오면 멈춤, 벗어나면 다시. 공지가 1개면 넘기지 않음, 0개면 아예 안 그림
//   - 동작 줄이기 설정이면 자동으로 넘기지 않음
//   - 보이기만 해서는 읽음 처리하지 않음 (눌러서 공지 상세를 열 때만 — 공지 화면이 기존대로 처리)
const STEP_MS = 5000;
const MOVE_MS = 400;
const MAX = 5;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// 순서: 고정 · 필독 먼저, 그다음 최근 올린 순
function tickerNotices(notices) {
  return notices
    .filter((n) => n.forMe !== false)
    .sort((a, b) => Number(Boolean(b.pinned || b.must)) - Number(Boolean(a.pinned || a.must)) || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
    .slice(0, MAX);
}

// 유형 배지: 필독(빨강) · 고정(호박) · 부서(청록) · 전체(회색)
function kindOf(n) {
  if (n.must) return { label: '필독', cls: 'must' };
  if (n.pinned) return { label: '고정', cls: 'pinned' };
  if (n.scope === 'department') return { label: '부서', cls: 'dept' };
  return { label: '전체', cls: 'all' };
}

const md = (at) => (at ? `${Number(at.slice(5, 7))}.${Number(at.slice(8, 10))}` : '');

export default function NoticeTicker({ notices }) {
  const list = tickerNotices(notices);
  const n = list.length;
  const [idx, setIdx] = useState(0);
  const [instant, setInstant] = useState(false);
  const [hold, setHold] = useState(false);
  const snap = useRef(null);

  // 공지가 줄어서(삭제 등) 지금 자리가 범위를 넘으면 처음으로
  const at = idx > n ? 0 : idx;

  useEffect(() => {
    if (n < 2 || hold || reducedMotion()) return undefined;
    const id = setInterval(() => {
      setInstant(false);
      setIdx((i) => {
        const to = i >= n ? 1 : i + 1;
        if (to === n) {
          clearTimeout(snap.current);
          snap.current = setTimeout(() => {
            setInstant(true);
            setIdx(0);
          }, MOVE_MS + 20);
        }
        return to;
      });
    }, STEP_MS);
    return () => clearInterval(id);
  }, [n, hold]);
  useEffect(() => () => clearTimeout(snap.current), []);

  if (n === 0) return null;
  const rows = n > 1 ? [...list, list[0]] : list;
  return (
    <section
      className="hr-ticker"
      aria-label="공지"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHold(false)}
    >
      <Icon name="megaphone" size={20} className="hr-ticker-icon" />
      <div className="hr-ticker-view">
        <ul className="hr-ticker-track" style={{ transform: `translateY(calc((var(--hr-tick-h) - 2px) * -${at}))`, transition: instant || reducedMotion() ? 'none' : undefined }}>
          {rows.map((x, i) => {
            const kind = kindOf(x);
            const hidden = i !== at % (n > 1 ? n + 1 : 1);
            return (
              <li key={`${x.id}-${i}`} className="hr-ticker-row" aria-hidden={hidden || undefined}>
                <span className={`hr-kind ${kind.cls}`}>{kind.label}</span>
                <Link to={`/w/notice?id=${x.id}`} className="hr-ticker-title" tabIndex={hidden ? -1 : undefined}>
                  {x.title}
                </Link>
                <span className="hr-ticker-meta">
                  {[x.scope === 'department' ? x.department : x.author?.nickname, md(x.createdAt)].filter(Boolean).join(' · ')}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
