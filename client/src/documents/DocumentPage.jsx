import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../calendar/Icon.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import { useDocList, useDoc, dueLabel, dueTone, md, DIR_LABEL, isClosed } from './docStore.js';
import DocumentEditor from './DocumentEditor.jsx';
import DocumentDetail from './DocumentDetail.jsx';
import DocumentGuide from './DocumentGuide.jsx';
import Pager from '../components/common/Pager.jsx';
import { OrgFilter, StatusFilter, DateFilter, FilterChips } from './DocFilters.jsx';
import './documents.css';
import Skeleton from '../components/common/Skeleton.jsx';

// 공문 대장 (실제 저장, /api/documents)
// - 위: 사용법 · 검색(제목 · 기관 · 문서번호 · 본문) · 수신 등록 · 발신 쓰기
// - 걸러내기: 전체 · 수신 · 발신 / 처리 중 · 완료 / 내 담당
// - 처음: 목록이 넓게, 게시판처럼 10개씩 ‹ 1 2 3 › (한 줄에 번호 · 제목 · 기관 · 상태 · 기한 · 담당 · 날짜)
//   공문을 누르면 목록이 왼쪽으로 좁아지고 자세히가 오른쪽에서 미끄러져 들어옴 (✕ 로 다시 넓게)
//   옆 목록은 7개씩 ‹ ● ○ ›, 두 칸 모두 내용 길이만큼. 좁은 화면은 목록 → 자세히 ("← 목록")
// ?id=공문 id 로 열면 그 공문 (채팅 카드 · 캘린더 · 홈 · 알림에서)
const TABS = [
  { key: '', label: '전체' },
  { key: 'in', label: '수신' },
  { key: 'out', label: '발신' },
];
const BOARD_PER_PAGE = 10;
const SIDE_PER_PAGE = 7;
const STATE_TABS = [
  { key: '', label: '모든 상태' },
  { key: 'open', label: '처리 중' },
  { key: 'done', label: '완료' },
];

export default function DocumentPage({ rooms: chatRooms, toast }) {
  const [params, setParams] = useSearchParams();
  const selId = Number(params.get('id')) || null;
  const [dir, setDir] = useState('');
  const [state, setState] = useState('');
  const [mine, setMine] = useState(false);
  const [org, setOrg] = useState(''); // 머리줄 걸러내기: 상대 기관
  const [statuses, setStatuses] = useState([]); // 상태 여러 개
  const [range, setRange] = useState(null); // 일자 { from, to, label }
  const [q, setQ] = useState('');
  const [qSent, setQSent] = useState(''); // 서버에 보낼 검색어 (치는 동안 0.3초 쉬면)
  useEffect(() => {
    const t = setTimeout(() => setQSent(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const [anchor, setAnchor] = useState(0); // 보고 있는 줄 번호 (전체 목록에서) → 넓은 목록 10개씩 · 옆 목록 7개씩 페이지가 이걸로 정해짐
  const [editor, setEditor] = useState(null); // { dir } 새로 · { doc } 고치기 · { replyTo } 회신
  const [guide, setGuide] = useState(false);

  // 게시판처럼 페이지: 넓은 목록 10개, 공문을 열었을 때 옆 목록 7개 (고른 공문이 든 페이지)
  const perPage = selId ? SIDE_PER_PAGE : BOARD_PER_PAGE;
  // 공문이 줄어 지금 페이지가 끝을 넘으면 마지막 페이지로 (빈 페이지에 "없어요"가 뜨지 않게)
  const [lastTotal, setLastTotal] = useState(null);
  const maxPage = lastTotal === null ? Infinity : Math.max(0, Math.ceil(lastTotal / perPage) - 1);
  const page = Math.min(Math.floor(anchor / perPage), maxPage);
  const offset = page * perPage;
  const { data, error } = useDocList({ dir, status: state, q: qSent, mine: mine ? 'assigned' : '', org, statuses, from: range?.from ?? '', to: range?.to ?? '', offset, limit: perPage });
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  const docs = data?.docs ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / perPage));
  // 볼 공문이 없을 때 한 줄: "전체 공문이 없어요" · "내 담당 공문이 없어요" · "처리 중인 수신 공문이 없어요" · "'○○' 공문이 없어요"
  const emptyText = q.trim()
    ? `'${q.trim()}' 공문이 없어요`
    : org || statuses.length || range
      ? '고른 조건에 맞는 공문이 없어요'
    : `${mine ? '내 담당 ' : ''}${{ open: '처리 중인 ', done: '완료된 ' }[state] ?? ''}${dir ? `${DIR_LABEL[dir]} ` : !mine && !state ? '전체 ' : ''}공문이 없어요`;
  const refilter = (fn) => (v) => {
    fn(v);
    setAnchor(0);
  };
  const { doc, error: docError } = useDoc(selId);

  const open = (id) => {
    const next = new URLSearchParams(params);
    if (id) next.set('id', String(id));
    else next.delete('id');
    setParams(next, { replace: !id });
  };
  // 버튼 옆 숫자: 지금 고른 다른 조건 안에서 (누르면 보이는 수와 같게)
  const openCount = data?.openCount ?? 0;
  const mineCount = data?.mineCount ?? 0;

  return (
    <div className={`tt-page dc-page ${selId ? 'has-sel' : ''}`}>
      <header className="dc-head">
        <h1>공문</h1>
        <button type="button" className="dc-iconbtn" onClick={() => setGuide(true)} aria-label="공문 사용법" data-tip="사용법">
          <Icon name="help" size={20} />
        </button>
        <div className="dc-tools">
          <label className="dc-search">
            <Glyph name="search" size={18} />
            <input value={q} onChange={(e) => refilter(setQ)(e.target.value)} placeholder="공문 검색" aria-label="공문 검색 (제목 · 기관 · 문서번호 · 본문)" />
          </label>
          <button type="button" className="dc-btn" onClick={() => setEditor({ dir: 'in' })}>
            ＋ 수신 등록
          </button>
          <button type="button" className="dc-btn primary" onClick={() => setEditor({ dir: 'out' })}>
            ＋ 발신 쓰기
          </button>
        </div>
      </header>

      <div className="dc-filters">
        <div className="dc-seg" role="tablist" aria-label="수신 · 발신">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={dir === t.key} className={dir === t.key ? 'on' : ''} onClick={() => {
                refilter(setDir)(t.key);
                setStatuses([]);
              }}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="dc-seg" role="tablist" aria-label="상태">
          {STATE_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={state === t.key} className={state === t.key ? 'on' : ''} onClick={() => refilter(setState)(t.key)}>
              {t.label}
              {t.key === 'open' && openCount > 0 && <small>{openCount}</small>}
            </button>
          ))}
        </div>
        <button type="button" className={`dc-mine ${mine ? 'on' : ''}`} onClick={() => refilter(setMine)(!mine)} aria-pressed={mine}>
          내 담당
          {mineCount > 0 && <small>{mineCount}</small>}
        </button>
      </div>

      <FilterChips org={org} statuses={statuses} range={range} onOrg={refilter(setOrg)} onStatuses={refilter(setStatuses)} onRange={refilter(setRange)} />
      {error && <p className="form-error">{error}</p>}
      <div className="dc-split">
        <div className="dc-list" aria-label="공문 목록">
          {!data && !error && <Skeleton count={selId ? 7 : 6} />}
          {data && docs.length === 0 && (
            <div className="dc-none">
              <span className="dc-none-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5M9 13h6M9 17h4" />
                </svg>
              </span>
              <strong>{emptyText}</strong>
            </div>
          )}
          {docs.length > 0 && (
            <div className="dc-thead" aria-hidden="true">
              <span>구분</span>
              <span>문서번호</span>
              <span>제목</span>
              <OrgFilter value={org} onChange={refilter(setOrg)} dir={dir} />
              <StatusFilter value={statuses} onChange={refilter(setStatuses)} dir={dir} />
              <span>회신 기한</span>
              <span>회신 · 의견</span>
              <span>담당</span>
              <DateFilter value={range} onChange={refilter(setRange)} />
            </div>
          )}
          <ul className={docs.length === 0 ? 'empty' : ''}>
            {docs.map((d, i) => (
              <li key={d.id}>
                <button type="button" className={`dc-row ${d.id === selId ? 'on' : ''} ${isClosed(d) ? 'done' : ''}`} onClick={() => {
                    setAnchor(offset + i);
                    open(d.id);
                  }}
                >
                  <span className="c-dir">
                    <span className={`dc-dir ${d.dir}`}>{DIR_LABEL[d.dir]}</span>
                  </span>
                  <span className="c-no">{d.docNo}</span>
                  <span className="c-date">
                    {md(d.docDate)}
                    <small className="c-date-k">{d.dir === 'in' ? ' 받음' : ' 시행'}</small>
                  </span>
                  <strong className="c-title">{d.title}</strong>
                  <span className="c-org">{d.org}</span>
                  <span className="c-status">
                    <span className={`dc-status s-${d.status}`}>{d.status}</span>
                  </span>
                  <span className="c-due">{dueLabel(d) && <span className={`dc-due ${dueTone(d)}`}>{dueLabel(d)}</span>}</span>
                  <span className="c-extra">
                    {d.replyCount > 0 && <span className="dc-tag">회신 {d.replyCount}</span>}
                    {d.noteCount > 0 && <span className="dc-tag">의견 {d.noteCount}</span>}
                  </span>
                  <span className="c-who">
                    {(d.assignee || d.department) && (
                      <>
                        <span className={`dc-who ${d.mineAssigned ? 'me' : ''}`} title={d.assignee ? `담당 ${d.assignee.nickname}` : `담당 ${d.department}`}>
                          {(d.assignee?.nickname ?? d.department).slice(0, 1)}
                        </span>
                        <span className="c-who-name">{d.assignee?.nickname ?? d.department}</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pager page={Math.min(page, pages - 1)} pages={pages} onChange={(n) => setAnchor(n * perPage)} variant={selId ? 'dots' : 'numbers'} />
        </div>
        {selId && (
        <div className="dc-pane">
          {doc ? (
            <DocumentDetail key={doc.id} doc={doc} chatRooms={chatRooms} onOpen={open} onBack={() => open(null)} onEdit={(d) => setEditor({ doc: d })} onReply={(d) => setEditor({ replyTo: d, dir: 'out' })} toast={toast} />
          ) : docError ? (
            <p className="muted dc-empty">{docError}</p>
          ) : (
            <Skeleton variant="detail" />
          )}
        </div>
        )}
      </div>

      {editor && (
        <DocumentEditor
          dir={editor.dir}
          doc={editor.doc}
          replyTo={editor.replyTo}
          chatRooms={chatRooms}
          onClose={() => setEditor(null)}
          onSaved={(saved, msg) => {
            toast(msg);
            open(saved.id);
          }}
        />
      )}
      {guide && <DocumentGuide onClose={() => setGuide(false)} />}
    </div>
  );
}
