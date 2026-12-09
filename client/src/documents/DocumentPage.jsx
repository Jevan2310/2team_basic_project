import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../calendar/Icon.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import { useDocList, useDoc, dueLabel, dueTone, md, DIR_LABEL, DONE } from './docStore.js';
import DocumentEditor from './DocumentEditor.jsx';
import DocumentDetail from './DocumentDetail.jsx';
import DocumentGuide from './DocumentGuide.jsx';
import Pager from './Pager.jsx';
import './documents.css';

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
  const [q, setQ] = useState('');
  const [anchor, setAnchor] = useState(0); // 보고 있는 줄 번호 (전체 목록에서) → 넓은 목록 10개씩 · 옆 목록 7개씩 페이지가 이걸로 정해짐
  const [editor, setEditor] = useState(null); // { dir } 새로 · { doc } 고치기 · { replyTo } 회신
  const [guide, setGuide] = useState(false);

  // 게시판처럼 페이지: 넓은 목록 10개, 공문을 열었을 때 옆 목록 7개 (고른 공문이 든 페이지)
  const perPage = selId ? SIDE_PER_PAGE : BOARD_PER_PAGE;
  const page = Math.floor(anchor / perPage);
  const offset = page * perPage;
  const { data, error } = useDocList({ dir, status: state, q: q.trim(), mine: mine ? 'assigned' : '', offset, limit: perPage });
  const docs = data?.docs ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / perPage));
  const filtered = Boolean(dir || state || mine || q.trim());
  const clearFilters = () => {
    setDir('');
    setState('');
    setMine(false);
    setQ('');
    setAnchor(0);
  };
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
  const counts = data?.counts ?? { in: {}, out: {} };
  const openCount = (counts.in['접수'] ?? 0) + (counts.in['검토중'] ?? 0) + (counts.out['작성중'] ?? 0);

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
            <button key={t.key} type="button" role="tab" aria-selected={dir === t.key} className={dir === t.key ? 'on' : ''} onClick={() => refilter(setDir)(t.key)}>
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
          {data?.myOpen > 0 && <small>{data.myOpen}</small>}
        </button>
      </div>

      {error && <p className="form-error">{error}</p>}
      <div className="dc-split">
        <div className="dc-list" aria-label="공문 목록">
          {data && docs.length === 0 && (
            <div className="dc-none">
              <span className="dc-none-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5M9 13h6M9 17h4" />
                </svg>
              </span>
              {filtered ? (
                <>
                  <strong>{q.trim() ? `"${q.trim()}" 공문이 없어요` : mine ? '내 담당 공문이 없어요' : '조건에 맞는 공문이 없어요'}</strong>
                  <p>다른 말로 찾거나 걸러내기를 풀어 보세요.</p>
                  <button type="button" className="dc-btn small" onClick={clearFilters}>
                    걸러내기 풀기
                  </button>
                </>
              ) : (
                <>
                  <strong>아직 공문이 없어요</strong>
                  <p>받은 공문은 수신 등록, 보낼 공문은 발신 쓰기로 시작해요.</p>
                  <span className="dc-none-actions">
                    <button type="button" className="dc-btn small" onClick={() => setEditor({ dir: 'in' })}>
                      ＋ 수신 등록
                    </button>
                    <button type="button" className="dc-btn primary small" onClick={() => setEditor({ dir: 'out' })}>
                      ＋ 발신 쓰기
                    </button>
                  </span>
                </>
              )}
            </div>
          )}
          <ul className={docs.length === 0 ? 'empty' : ''}>
            {docs.map((d, i) => (
              <li key={d.id}>
                <button type="button" className={`dc-row ${d.id === selId ? 'on' : ''} ${d.status === DONE[d.dir] ? 'done' : ''}`} onClick={() => {
                    setAnchor(offset + i);
                    open(d.id);
                  }}
                >
                  <span className="c-dir">
                    <span className={`dc-dir ${d.dir}`}>{DIR_LABEL[d.dir]}</span>
                  </span>
                  <span className="c-no">{d.docNo}</span>
                  <span className="c-date">{md(d.docDate)}</span>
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
                      <span className={`dc-who ${d.mineAssigned ? 'me' : ''}`} title={d.assignee ? `담당 ${d.assignee.nickname}` : `담당 ${d.department}`}>
                        {(d.assignee?.nickname ?? d.department).slice(0, 1)}
                      </span>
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
            <p className="muted dc-empty">불러오는 중…</p>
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
