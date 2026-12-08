import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { useNotices, noticeApi, scopeLabel } from './noticeStore.js';

// 공지 목록 패널 — 목록 아이콘을 누르면 아이콘 아래로 말풍선처럼 미끄러져 열림
//   q: 위쪽 검색칸의 글자 (비면 모든 공지). 제목·내용·쓴 사람 이름으로 서버가 찾음 (오래된 공지까지)
//   15개씩 페이지 (‹ 이전 · 다음 ›), 패널 안은 스크롤. 줄을 누르면 onPick(id) → 그 공지를 크게
//   바깥을 누르거나 Esc → onClose. 공지가 바뀌면(실시간) 지금 페이지를 다시 받음
const SIZE = 15;

const shortDate = (at) => {
  const [, m, d] = (at ?? '').slice(0, 10).split('-').map(Number);
  return `${String(at).slice(2, 4)}.${m}.${d}`;
};

export default function NoticeArchive({ q, onPick, onClose, anchorRef }) {
  const { token } = useAuth();
  const { notices: live } = useNotices(); // 실시간으로 바뀌면 다시 받으려고 (내용은 따로 받음)
  const [page, setPage] = useState(0);
  const [result, setResult] = useState({ key: '', notices: [], total: 0, error: '' });
  const box = useRef(null);
  const listRef = useRef(null);
  const key = `${q}|${page}`;

  // 검색어가 바뀌면 첫 페이지로 (그리는 중에 상태를 맞춤)
  const [lastQ, setLastQ] = useState(q);
  if (lastQ !== q) {
    setLastQ(q);
    setPage(0);
  }

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      noticeApi
        .search(token, { q, page, size: SIZE })
        .then((d) => alive && setResult({ key: `${q}|${page}`, notices: d.notices, total: d.total, error: '' }))
        .catch((err) => alive && setResult({ key: `${q}|${page}`, notices: [], total: 0, error: err.message }));
    }, 200); // 글자를 치는 동안은 기다렸다가
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, page, token, live]);

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: 0 });
  }, [page]);

  useEffect(() => {
    const onDown = (e) => {
      if (box.current?.contains(e.target) || anchorRef?.current?.contains(e.target)) return;
      onClose();
    };
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, anchorRef]);

  // 말풍선 꼬리를 목록 아이콘 가운데에 (쓰기 버튼이 있고 없음에 따라 자리가 달라서 재서 맞춤)
  const [tail, setTail] = useState(null);
  useLayoutEffect(() => {
    const tools = anchorRef?.current;
    const icon = tools?.querySelector('.nt-icon-btn');
    if (!tools || !icon) return;
    const t = tools.getBoundingClientRect();
    const i = icon.getBoundingClientRect();
    setTail(Math.round(t.right - (i.left + i.width / 2) - 6));
  }, [anchorRef]);

  const loading = result.key !== key;
  const pages = Math.max(1, Math.ceil(result.total / SIZE));

  return (
    <div className="nt-archive" ref={box} role="dialog" aria-label="공지 목록" style={tail === null ? undefined : { '--tail': `${tail}px` }}>
      <div className="nt-archive-head">
        <strong>{q ? `'${q}' 검색 결과` : '모든 공지'}</strong>
        <span className="muted">{loading ? '찾는 중…' : `${result.total}건`}</span>
      </div>
      {result.error && <p className="form-error">{result.error}</p>}
      <ul className="nt-archive-list" ref={listRef}>
        {!loading && result.notices.length === 0 && <li className="nt-archive-none muted">{q ? '맞는 공지가 없어요' : '공지가 없어요'}</li>}
        {result.notices.map((n) => (
          <li key={n.id}>
            <button type="button" className={n.forMe && !n.read ? 'nt-unread' : ''} onClick={() => onPick(n.id)}>
              <span className="nt-archive-title">
                {n.forMe && !n.read && <i className="nt-dot" aria-label="안 읽음" />}
                {n.starred && <b className="nt-star-mark" aria-label="중요 표시">★</b>}
                {n.pinned && <small className="tt-tag">고정</small>}
                {n.must && <small className="tt-tag red">필독</small>}
                <span>{n.title}</span>
              </span>
              <span className="nt-archive-meta muted">
                {scopeLabel(n)} · {n.author?.nickname ?? '(나간 사람)'} · {shortDate(n.createdAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="nt-pager">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="이전 페이지">
            ‹ 이전
          </button>
          <span className="muted">
            {page + 1} / {pages}
          </span>
          <button type="button" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="다음 페이지">
            다음 ›
          </button>
        </div>
      )}
    </div>
  );
}
