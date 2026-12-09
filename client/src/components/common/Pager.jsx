// 목록 아래 페이지 넘기기 (공문 · 결재 목록이 같이 씀, 모양은 index.css 의 .dc-pager)
//   variant 'numbers': ‹ 1 2 3 … 9 › (게시판, 넓은 목록)
//   variant 'dots':    ‹ ● ○ ○ › (좁은 옆 목록 — 캘린더 다가오는 일정과 같은 모양, 페이지가 많으면 "3 / 12")
//   page: 0부터, pages: 전체 페이지 수, onChange(page) — 한 페이지뿐이어도 늘 보임 (화살표만 흐리게)
const chevron = (d) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

// 보여 줄 번호들: 처음 · 끝 · 지금 주변, 사이는 '…'
function numbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const set = new Set([0, pages - 1, page - 1, page, page + 1].filter((n) => n >= 0 && n < pages));
  const list = [...set].sort((a, b) => a - b);
  const out = [];
  list.forEach((n, i) => {
    if (i > 0 && n - list[i - 1] > 1) out.push('gap' + n);
    out.push(n);
  });
  return out;
}

export default function Pager({ page, pages, onChange, variant = 'numbers', label = '목록 페이지' }) {
  const go = (n) => onChange(Math.max(0, Math.min(pages - 1, n)));
  return (
    <nav className={`dc-pager ${variant}`} aria-label={label}>
      <button type="button" className="dc-pg-arrow" onClick={() => go(page - 1)} disabled={page === 0} aria-label="이전 페이지">
        {chevron('M15 6l-6 6 6 6')}
      </button>
      {variant === 'numbers' ? (
        numbers(page, pages).map((n) =>
          typeof n === 'string' ? (
            <span key={n} className="dc-pg-gap" aria-hidden="true">
              …
            </span>
          ) : (
            <button key={n} type="button" className={`dc-pg-num ${n === page ? 'on' : ''}`} onClick={() => go(n)} aria-current={n === page ? 'page' : undefined} aria-label={`${n + 1}페이지`}>
              {n + 1}
            </button>
          ),
        )
      ) : pages <= 8 ? (
        <span className="dc-pg-dots">
          {Array.from({ length: pages }, (_, n) => (
            <button key={n} type="button" className={`dc-pg-dot ${n === page ? 'on' : ''}`} onClick={() => go(n)} aria-current={n === page ? 'page' : undefined} aria-label={`${n + 1}페이지`} />
          ))}
        </span>
      ) : (
        <span className="dc-pg-count">
          {page + 1} / {pages}
        </span>
      )}
      <button type="button" className="dc-pg-arrow" onClick={() => go(page + 1)} disabled={page >= pages - 1} aria-label="다음 페이지">
        {chevron('M9 6l6 6-6 6')}
      </button>
    </nav>
  );
}
