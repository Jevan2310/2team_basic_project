import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Dialog from '../components/common/Dialog.jsx';
import FileCard from '../components/messages/FileCard.jsx';
import { useAuth } from '../auth/useAuth.js';
import { dateLabel, todayKey } from '../workspace/demoData.js';
import NoticeEditor from './NoticeEditor.jsx';
import NoticeArchive from './NoticeArchive.jsx';
import NoticeGuide from './NoticeGuide.jsx';
import Icon from '../calendar/Icon.jsx';
import UpcomingPager from '../calendar/UpcomingPager.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import { useNotices, noticeApi, bodyOf, scopeLabel, cardSize, isNew, whenLabel, googleEventOf } from './noticeStore.js';
import RailIcon from '../components/common/Icon.jsx';
import { useGoogleStatus, addGoogleEvent, googleTemplateUrl } from '../google/googleCalendar.js';
import Markdown from '../components/common/Markdown.jsx';
import { stripMarkdown } from '../lib/markdown.js';
import './notices.css';
import Skeleton from '../components/common/Skeleton.jsx';

// 공지 (실제 저장) — 전체 공지(관리자) · 부서 공지(그 부서 사람). 필독·고정·첨부·읽음 확인·다시 알리기·★ 중요 표시(나만)
// 카드를 누르면 게시판이 오른쪽으로 밀려 '다른 공지' 목록이 되고, 왼쪽에 그 공지가 크게 열림. 주소 ?id=3 이면 그 공지를 열어 둠 (채팅 카드·알림에서 넘어올 때). 내가 대상인 공지를 열면 읽음으로
const TABS = [
  ['all', '모두'],
  ['unread', '안 읽음'],
  ['star', '중요'],
  ['must', '필독'],
  ['company', '전체 공지'],
  ['dept', '부서 공지'],
];
const pick = {
  all: () => true,
  unread: (n) => n.forMe && !n.read,
  star: (n) => n.starred,
  must: (n) => n.must,
  company: (n) => n.scope === 'all',
  dept: (n) => n.scope === 'department',
};

const CARDS = 12; // 첫 화면 카드 수 (그보다 지난 공지는 목록 패널에서)
const SIDE_PER_PAGE = 6; // 공지 보기 오른쪽 목록의 한 페이지
const SIZES = ['big', 'mid', 'small']; // 큰 카드 → 보통 → 작은 카드 순서로 (같은 크기 안에서는 고정 먼저 최신순)
const day = (at) => at?.slice(0, 10) ?? '';
const shortDate = (at) => {
  const d = day(at);
  if (d === todayKey()) return at.slice(11, 16);
  const [, m, dd] = d.split('-').map(Number);
  return `${m}/${dd}`;
};

export default function NoticePage({ rooms, toast }) {
  const { token } = useAuth();
  const { notices, total, canWrite, error, loaded, unread } = useNotices();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('all');
  const [editor, setEditor] = useState(null); // { notice? }
  const [query, setQuery] = useState(''); // 공지 검색 (목록 패널에 결과)
  const [archive, setArchive] = useState(false); // 목록 패널 열림
  const [guide, setGuide] = useState(false); // 사용법 창
  const toolsRef = useRef(null);
  const list = notices.filter(pick[tab]);
  const selId = Number(params.get('id')) || null;
  // 목록(최근 100개)에 없는 오래된 공지 (검색·채팅 카드·알림으로 열 때) → 따로 받음. 목록이 바뀌면(실시간) 다시
  const inList = selId ? notices.find((n) => n.id === selId) : null;
  const [extra, setExtra] = useState(null); // { id, notice | null(없거나 못 봄) }
  useEffect(() => {
    if (!selId || !loaded || inList) return undefined;
    let alive = true;
    noticeApi
      .get(token, selId)
      .then((n) => alive && setExtra({ id: selId, notice: n }))
      .catch(() => alive && setExtra({ id: selId, notice: null }));
    return () => {
      alive = false;
    };
  }, [selId, loaded, inList, notices, token]);
  const sel = inList ?? (extra?.id === selId ? extra.notice : undefined); // undefined = 아직 받는 중
  const canWriteAny = canWrite.all || canWrite.departments.length > 0;

  const open = (id) => setParams({ id: String(id) });
  const back = () => setParams({});

  const editorEl = editor && (
    <NoticeEditor
      notice={editor.notice}
      rooms={rooms}
      onClose={() => setEditor(null)}
      onSaved={(saved, roomName, cardError) => {
        toast(
          editor.notice
            ? '공지를 고쳤어요.'
            : cardError
              ? `공지는 올렸지만 채팅방에 카드를 보내지 못했어요: ${cardError}`
              : roomName
                ? `공지를 올리고 # ${roomName} 에 카드를 보냈어요.`
                : '공지를 올렸어요.',
        );
        open(saved.id);
      }}
    />
  );

  // 공지를 보다가 게시판으로 돌아올 때만 게시판이 오른쪽에서 돌아오는 움직임 (그리는 중에 상태를 맞춤)
  const [prevSel, setPrevSel] = useState(selId);
  const [returning, setReturning] = useState(false);
  if (prevSel !== selId) {
    setPrevSel(selId);
    setReturning(prevSel !== null && selId === null);
  }

  // ── 공지 보기: 왼쪽 공지 크게 + 오른쪽 다른 공지 목록 (게시판이 오른쪽으로 밀려난 모양) ──
  if (selId) {
    return (
      <div className="tt-page nt-page reading">
        <button type="button" className="nt-back" onClick={back}>
          ← 게시판으로
        </button>
        <div className="nt-reader">
          <div className="nt-reader-main">
            {!loaded || sel === undefined ? (
              <Skeleton variant="detail" />
            ) : sel ? (
              <NoticeDetail key={sel.id} n={sel} token={token} toast={toast} onEdit={() => setEditor({ notice: sel })} onDeleted={back} />
            ) : (
              <div className="nt-empty">
                <strong>없거나 볼 수 없는 공지예요</strong>
                <p className="muted">지워졌거나, 다른 부서 공지일 수 있어요.</p>
              </div>
            )}
          </div>
          {loaded && <NoticeSide notices={notices} selId={selId} onPick={open} />}
        </div>
        {editorEl}
      </div>
    );
  }

  // ── 카드 게시판: 중요·안 읽은 공지는 크게, 읽은 공지는 작게 (CARDS 개까지). 더 지난 공지·검색은 목록 패널 ──
  const sorted = SIZES.flatMap((size) => list.filter((n) => cardSize(n) === size));
  const cards = sorted.slice(0, CARDS);
  const group = (size) => cards.filter((n) => cardSize(n) === size);
  const star = (n) =>
    noticeApi
      .star(token, n.id, !n.starred)
      .then(() => toast(n.starred ? '중요 표시를 뺐어요.' : '중요 표시했어요. 읽은 뒤에도 크게 보여요.'))
      .catch((err) => toast(err.message));
  return (
    <div className={`tt-page nt-page ${returning ? 'nt-return' : ''}`} onAnimationEnd={(e) => returning && e.animationName === 'nt-back-board' && setReturning(false)}>
      <header className="nt-head">
        <h1>공지</h1>
        {/* 사용법은 제목 바로 옆 (공문 · 결재 · 주간보고 · 캘린더와 같은 자리) */}
        <button type="button" className="tt-iconbtn nt-help" onClick={() => setGuide(true)} aria-label="공지 사용법" data-tip="사용법">
          <Icon name="help" size={20} />
        </button>
        <div className="nt-tools" ref={toolsRef}>
          <label className="nt-search">
            <Glyph name="search" size={18} />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim()) setArchive(true);
              }}
              onFocus={() => query.trim() && setArchive(true)}
              placeholder="공지 검색"
              aria-label="공지 검색 (제목·내용·쓴 사람)"
            />
          </label>
          <button type="button" className={`nt-icon-btn ${archive ? 'on' : ''}`} onClick={() => setArchive((v) => !v)} aria-expanded={archive} aria-label="모든 공지 목록" title="모든 공지 목록">
            <Glyph name="menu" size={20} />
          </button>
          {canWriteAny && (
            <button type="button" className="nt-write" onClick={() => setEditor({})}>
              ＋ 공지 쓰기
            </button>
          )}
          {archive && (
            <NoticeArchive
              q={query.trim()}
              anchorRef={toolsRef}
              onClose={() => setArchive(false)}
              onPick={(id) => {
                setArchive(false);
                open(id);
              }}
            />
          )}
        </div>
      </header>
      <div className="tt-tabs">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {label}
            {k === 'unread' && unread > 0 && <small>{unread}</small>}
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
      {!loaded ? (
        <Skeleton variant="card" count={6} />
      ) : notices.length === 0 ? (
        <div className="nt-empty">
          <strong>아직 공지가 없어요</strong>
          <p className="muted">{canWriteAny ? '＋ 공지 쓰기로 첫 공지를 올려 보세요.' : '공지가 올라오면 여기에 보여요.'}</p>
        </div>
      ) : cards.length === 0 ? (
        <div className="nt-empty">
          <strong>이 목록에는 공지가 없어요</strong>
        </div>
      ) : (
        <>
          {SIZES.map((size) => {
            const items = group(size);
            if (!items.length) return null;
            return (
              <section key={size} className="nt-group">
                {size === 'small' && <h2 className="nt-group-title">읽은 공지</h2>}
                <div className={`nt-cards ${size}`}>
                  {items.map((n) => (
                    <NoticeCard key={n.id} n={n} size={size} onOpen={() => open(n.id)} onStar={() => star(n)} />
                  ))}
                </div>
              </section>
            );
          })}
          {(list.length > CARDS || total > notices.length) && (
            <button type="button" className="nt-more" onClick={() => setArchive(true)}>
              모든 공지 보기 · {total}건
            </button>
          )}
        </>
      )}
      {guide && <NoticeGuide onClose={() => setGuide(false)} />}
      {editorEl}
    </div>
  );
}

// 공지를 볼 때 오른쪽의 공지 목록 — 6개씩 페이지(캘린더 '다가오는 일정'과 같은 ‹ ● ● › 넘기기), 처음엔 지금 공지가 있는 페이지. 누르면 그 공지로
function NoticeSide({ notices, selId, onPick }) {
  const at = Math.max(0, notices.findIndex((n) => n.id === selId));
  return (
    <aside className="nt-side" aria-label="다른 공지">
      <div className="nt-side-head">
        <strong>공지 목록</strong>
        <span className="muted">{notices.length}건</span>
      </div>
      <div className="nt-side-list">
        <UpcomingPager
          items={notices}
          perPage={SIDE_PER_PAGE}
          initialPage={Math.floor(at / SIDE_PER_PAGE)}
          label="공지 목록 페이지"
          empty="공지가 없어요"
          renderItem={(n) => {
            const unread = n.forMe && !n.read;
            return (
              <li key={n.id}>
                <button type="button" className={`${n.id === selId ? 'on' : ''} ${unread ? 'nt-unread' : ''}`} aria-current={n.id === selId} onClick={() => onPick(n.id)}>
                  <span className="nt-side-title">
                    {unread && <i className="nt-dot" aria-label="안 읽음" />}
                    {n.starred && <b className="nt-star-mark" aria-label="중요 표시">★</b>}
                    {n.must && <small className="tt-tag red">필독</small>}
                    <span>{n.title}</span>
                  </span>
                  <span className="nt-side-meta muted">
                    {scopeLabel(n)} · {n.author?.nickname ?? '(나간 사람)'} · {shortDate(n.createdAt)}
                  </span>
                </button>
              </li>
            );
          }}
        />
      </div>
    </aside>
  );
}

// 카드 하나 — 크기(big·mid·small)에 따라 보이는 내용이 다름. 오른쪽 위 ☆ 은 나만 보는 중요 표시
function NoticeCard({ n, size, onOpen, onStar }) {
  const unread = n.forMe && !n.read;
  return (
    <div className={`nt-card ${size} ${n.pinned ? 'pinned' : ''} ${unread ? 'nt-unread' : ''}`}>
      <button type="button" className="nt-card-open" onClick={onOpen}>
        <span className="nt-card-tags">
          {unread && <i className="nt-dot" aria-label="안 읽음" />}
          {n.pinned && <small className="tt-tag">고정</small>}
          {n.must && <small className="tt-tag red">필독</small>}
          {isNew(n) && size !== 'small' && <small className="tt-tag nt-new">NEW</small>}
          <small className="nt-scope">{scopeLabel(n)}</small>
        </span>
        <strong className="nt-card-title">{n.title}</strong>
        {n.eventDate && size !== 'small' && <span className="nt-card-when">{whenLabel(n)}</span>}
        {size !== 'small' && <span className="nt-card-body">{stripMarkdown(n.body) || '(내용 없음)'}</span>}
        <span className="nt-card-foot">
          <span className="muted">
            {n.author?.nickname ?? '(나간 사람)'} · {shortDate(n.createdAt)}
            {n.fileIds.length > 0 && ` · 첨부 ${n.fileIds.length}`}
          </span>
          {size !== 'small' && (
            <span className="nt-card-read" title={`${n.readCount}/${n.total}명 읽음`}>
              <span className="nt-mini-bar">
                <span style={{ width: `${n.total ? (n.readCount / n.total) * 100 : 0}%` }} />
              </span>
              {n.readCount}/{n.total}
            </span>
          )}
        </span>
      </button>
      <StarButton on={n.starred} onClick={onStar} />
    </div>
  );
}

function StarButton({ on, onClick, label }) {
  return (
    <button type="button" className={`nt-star ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on} aria-label={on ? '중요 표시 빼기' : '중요 표시 (나만 보여요)'} title={on ? '중요 표시 빼기' : '중요 표시 — 나만 보여요, 읽어도 크게'}>
      <span aria-hidden="true">{on ? '★' : '☆'}</span>
      {label && <span>{label}</span>}
    </button>
  );
}

// 일시 있는 공지 → 내 Google 캘린더에 추가. 구글 계정 연결(쓰기 가능)이면 바로 넣고,
// 아니면(주소 연결·연결 안 함) 내용이 채워진 구글 캘린더 화면을 새 탭으로 (저장은 본인이 누름)
function GoogleAdd({ n, token, toast }) {
  const google = useGoogleStatus();
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const g = googleEventOf(n);
  if (!g) return null;
  if (google?.canAdd) {
    return (
      <button
        type="button"
        className="nt-gcal"
        disabled={busy || added}
        onClick={async () => {
          setBusy(true);
          try {
            await addGoogleEvent(token, g);
            setAdded(true);
            toast('내 Google 캘린더에 넣었어요.');
          } catch (err) {
            toast(`Google 캘린더에 넣지 못했어요: ${err.message}`);
          } finally {
            setBusy(false);
          }
        }}
      >
        {added ? '✓ Google 캘린더에 넣음' : busy ? '넣는 중…' : '＋ Google 캘린더'}
      </button>
    );
  }
  return (
    <a className="nt-gcal" href={googleTemplateUrl(g)} target="_blank" rel="noreferrer" title="Google 캘린더가 새 탭에서 열려요. 저장을 누르면 추가돼요">
      ＋ Google 캘린더
    </a>
  );
}

function NoticeDetail({ n, token, toast, onEdit, onDeleted }) {
  const [readers, setReaders] = useState(null); // 고칠 수 있는 사람만: { read, unread }
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const pct = n.total ? Math.round((n.readCount / n.total) * 100) : 0;

  // 내가 대상인데 안 읽었으면 읽음으로 (열면 바로)
  useEffect(() => {
    if (n.forMe && !n.read) noticeApi.read(token, n.id).catch(() => {});
  }, [n.id, n.forMe, n.read, token]);

  // 쓴 사람·관리자: 누가 읽었는지 (읽음 수가 바뀌면 다시)
  useEffect(() => {
    if (!n.canEdit) return undefined;
    let alive = true;
    noticeApi
      .get(token, n.id)
      .then((d) => alive && setReaders(d.readers ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [n.id, n.canEdit, n.readCount, token]);

  const run = async (fn, done) => {
    setBusy(true);
    try {
      const r = await fn();
      if (done) toast(typeof done === 'function' ? done(r) : done);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="nt-article">
      <div className="nt-detail-head">
        <div className="nt-article-titles">
          <span className="nt-card-tags">
            {n.pinned && <small className="tt-tag">고정</small>}
            {n.must && <small className="tt-tag red">필독</small>}
            <small className="nt-scope">{scopeLabel(n)} 공지</small>
          </span>
          <h1>{n.title}</h1>
        </div>
        <div className="nt-actions">
          <StarButton
            on={n.starred}
            label={n.starred ? '중요' : '중요 표시'}
            onClick={() => run(() => noticeApi.star(token, n.id, !n.starred), n.starred ? '중요 표시를 뺐어요.' : '중요 표시했어요. 읽은 뒤에도 크게 보여요.')}
          />
          {n.canEdit && (
            <>
              <button type="button" className="nt-act" disabled={busy} onClick={() => run(() => noticeApi.update(token, n.id, bodyOf(n, { pinned: !n.pinned })), n.pinned ? '고정을 풀었어요.' : '맨 위에 고정했어요.')}>
                {n.pinned ? '고정 해제' : '고정'}
              </button>
              <button type="button" className="nt-act" disabled={busy} onClick={onEdit}>
                고치기
              </button>
              <button type="button" className="nt-act danger" disabled={busy} onClick={() => setConfirming(true)}>
                지우기
              </button>
            </>
          )}
        </div>
      </div>
      <p className="muted nt-meta">
        {n.author ? `${n.author.nickname}${n.author.department ? ` · ${n.author.department}` : ''}` : '(나간 사람)'} · {dateLabel(day(n.createdAt))} {n.createdAt.slice(11, 16)}
        {n.updatedAt !== n.createdAt && ' · 수정됨'}
      </p>
      {n.eventDate && (
        <div className="nt-when-box">
          <span className="nt-when-icon" aria-hidden="true" title="캘린더에도 보여요">
            <RailIcon name="calendar" />
          </span>
          <span className="nt-when-text">{whenLabel(n)}</span>
          <GoogleAdd n={n} token={token} toast={toast} />
        </div>
      )}
      {n.body ? <Markdown text={n.body} className="nt-article-body" /> : <p className="muted nt-article-body">(내용 없음)</p>}

      {n.fileIds.length > 0 && (
        <div className="nt-attachments">
          <h3>첨부 {n.fileIds.length}</h3>
          <ul className="nt-files">
            {n.fileIds.map((id) => (
              <li key={id}>
                <FileCard fileId={id} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="tt-readbar">
        <div className="tt-readbar-top">
          <strong>읽음 확인</strong>
          <span>
            {n.readCount} / {n.total}명 ({pct}%)
          </span>
        </div>
        <div className="tt-bar">
          <span style={{ width: `${pct}%` }} />
        </div>
        {readers && readers.unread.length > 0 && (
          <>
            <p className="nt-who">
              <span className="muted">안 읽은 사람</span> {readers.unread.map((u) => u.nickname).join(', ')}
            </p>
            <button
              type="button"
              className="tt-ghost"
              disabled={busy}
              onClick={() => run(() => noticeApi.remind(token, n.id), (r) => (r.sent ? `${r.sent}명에게 다시 알렸어요.` : '알릴 사람이 없어요.'))}
            >
              안 읽은 사람에게 다시 알리기
            </button>
          </>
        )}
        {readers && readers.unread.length === 0 && <p className="muted">모두 읽었어요.</p>}
      </div>

      {confirming && (
        <Dialog title="공지 지우기" onClose={() => setConfirming(false)}>
          <p>
            <strong>{n.title}</strong> 공지를 지울까요? 읽음 기록도 함께 지워지고 되돌릴 수 없어요. 첨부 파일은 드라이브에 그대로 있어요.
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirming(false)}>
              취소
            </button>
            <button
              type="button"
              className="danger-fill"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await noticeApi.remove(token, n.id);
                  setConfirming(false);
                  onDeleted();
                }, '공지를 지웠어요.')
              }
            >
              지우기
            </button>
          </div>
        </Dialog>
      )}
    </article>
  );
}
