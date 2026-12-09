import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../calendar/Icon.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import { useDocList, useDoc, dueLabel, dueTone, md, DIR_LABEL, DONE } from './docStore.js';
import DocumentEditor from './DocumentEditor.jsx';
import DocumentDetail from './DocumentDetail.jsx';
import DocumentGuide from './DocumentGuide.jsx';
import './documents.css';

// 공문 대장 (실제 저장, /api/documents)
// - 위: 사용법 · 검색(제목 · 기관 · 문서번호 · 본문) · 수신 등록 · 발신 쓰기
// - 걸러내기: 전체 · 수신 · 발신 / 처리 중 · 완료 / 내 담당
// - 왼쪽 목록 · 오른쪽 자세히 (좁으면 목록 → 누르면 자세히, "← 목록")
// ?id=공문 id 로 열면 그 공문 (채팅 카드 · 캘린더 · 홈 · 알림에서)
const TABS = [
  { key: '', label: '전체' },
  { key: 'in', label: '수신' },
  { key: 'out', label: '발신' },
];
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
  const [editor, setEditor] = useState(null); // { dir } 새로 · { doc } 고치기 · { replyTo } 회신
  const [guide, setGuide] = useState(false);

  // '완료'는 서버에 상태 하나씩이라 화면에서 거름 (처리완료 · 발송완료)
  const { data, error } = useDocList({ dir, status: state === 'open' ? 'open' : '', q: q.trim(), mine: mine ? 'assigned' : '' });
  const docs = (data?.docs ?? []).filter((d) => state !== 'done' || d.status === DONE[d.dir]);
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
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="공문 검색" aria-label="공문 검색 (제목 · 기관 · 문서번호 · 본문)" />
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
            <button key={t.key} type="button" role="tab" aria-selected={dir === t.key} className={dir === t.key ? 'on' : ''} onClick={() => setDir(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="dc-seg" role="tablist" aria-label="상태">
          {STATE_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={state === t.key} className={state === t.key ? 'on' : ''} onClick={() => setState(t.key)}>
              {t.label}
              {t.key === 'open' && openCount > 0 && <small>{openCount}</small>}
            </button>
          ))}
        </div>
        <button type="button" className={`dc-mine ${mine ? 'on' : ''}`} onClick={() => setMine((m) => !m)} aria-pressed={mine}>
          내 담당
          {data?.myOpen > 0 && <small>{data.myOpen}</small>}
        </button>
      </div>

      {error && <p className="form-error">{error}</p>}
      <div className="dc-split">
        <div className="dc-list" aria-label="공문 목록">
          {data && docs.length === 0 && <p className="muted dc-empty">{q.trim() ? '찾는 공문이 없어요.' : mine ? '내 담당 공문이 없어요.' : '아직 공문이 없어요. 위의 "수신 등록" · "발신 쓰기"로 시작해 보세요.'}</p>}
          <ul>
            {docs.map((d) => (
              <li key={d.id}>
                <button type="button" className={`dc-row ${d.id === selId ? 'on' : ''} ${d.status === DONE[d.dir] ? 'done' : ''}`} onClick={() => open(d.id)}>
                  <span className="dc-row-top">
                    <span className={`dc-dir ${d.dir}`}>{DIR_LABEL[d.dir]}</span>
                    <span className="dc-row-no">{d.docNo}</span>
                    <span className="dc-row-date">{md(d.docDate)}</span>
                  </span>
                  <strong className="dc-row-title">{d.title}</strong>
                  <span className="dc-row-meta">
                    <span className="dc-row-org">{d.org}</span>
                    <span className={`dc-status s-${d.status}`}>{d.status}</span>
                    {dueLabel(d) && <span className={`dc-due ${dueTone(d)}`}>{dueLabel(d)}</span>}
                    {d.replyCount > 0 && <span className="dc-tag">회신 {d.replyCount}</span>}
                    {d.noteCount > 0 && <span className="dc-tag">의견 {d.noteCount}</span>}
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
        </div>
        <div className="dc-pane">
          {selId && doc ? (
            <DocumentDetail key={doc.id} doc={doc} chatRooms={chatRooms} onOpen={open} onBack={() => open(null)} onEdit={(d) => setEditor({ doc: d })} onReply={(d) => setEditor({ replyTo: d, dir: 'out' })} toast={toast} />
          ) : selId && docError ? (
            <p className="muted dc-empty">{docError}</p>
          ) : (
            <div className="dc-pane-empty">
              <Glyph name="doc" size={40} />
              <p>왼쪽에서 공문을 고르면 여기에 보여요.</p>
            </div>
          )}
        </div>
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
