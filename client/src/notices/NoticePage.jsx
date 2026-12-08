import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Dialog from '../components/common/Dialog.jsx';
import FileCard from '../components/messages/FileCard.jsx';
import { useAuth } from '../auth/useAuth.js';
import { PageHead } from '../workspace/FeaturePages.jsx';
import { dateLabel, todayKey } from '../workspace/demoData.js';
import NoticeEditor from './NoticeEditor.jsx';
import { useNotices, noticeApi, bodyOf, scopeLabel } from './noticeStore.js';
import './notices.css';

// 공지 (실제 저장) — 전체 공지(관리자) · 부서 공지(그 부서 사람). 필독·고정·첨부·읽음 확인·다시 알리기
// 주소 ?id=3 이면 그 공지를 열어 둠 (채팅 카드·알림에서 넘어올 때). 내가 대상인 공지를 열면 읽음으로
const TABS = [
  ['all', '모두'],
  ['unread', '안 읽음'],
  ['must', '필독'],
  ['company', '전체 공지'],
  ['dept', '부서 공지'],
];
const pick = {
  all: () => true,
  unread: (n) => n.forMe && !n.read,
  must: (n) => n.must,
  company: (n) => n.scope === 'all',
  dept: (n) => n.scope === 'department',
};

const day = (at) => at?.slice(0, 10) ?? '';
const shortDate = (at) => {
  const d = day(at);
  if (d === todayKey()) return at.slice(11, 16);
  const [, m, dd] = d.split('-').map(Number);
  return `${m}/${dd}`;
};

export default function NoticePage({ rooms, toast }) {
  const { token } = useAuth();
  const { notices, canWrite, error, loaded, unread } = useNotices();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('all');
  const [editor, setEditor] = useState(null); // { notice? }
  const list = notices.filter(pick[tab]);
  const pinned = list.filter((n) => n.pinned);
  const rest = list.filter((n) => !n.pinned);
  const selId = Number(params.get('id')) || null;
  const sel = selId ? notices.find((n) => n.id === selId) : null;
  const canWriteAny = canWrite.all || canWrite.departments.length > 0;

  const open = (id) => setParams({ id: String(id) });
  const back = () => setParams({});

  const editorEl = editor && (
    <NoticeEditor
      notice={editor.notice}
      rooms={rooms}
      onClose={() => setEditor(null)}
      onSaved={(saved, roomName) => {
        toast(editor.notice ? '공지를 고쳤어요.' : roomName ? `공지를 올리고 # ${roomName} 에 카드를 보냈어요.` : '공지를 올렸어요.');
        open(saved.id);
      }}
    />
  );

  // ── 공지 하나 (가운데 크게) ──
  if (selId) {
    return (
      <div className="tt-page nt-page">
        <button type="button" className="nt-back" onClick={back}>
          ← 공지 목록
        </button>
        {!loaded ? (
          <p className="muted">불러오는 중…</p>
        ) : sel ? (
          <NoticeDetail key={sel.id} n={sel} token={token} toast={toast} onEdit={() => setEditor({ notice: sel })} onDeleted={back} />
        ) : (
          <div className="nt-empty">
            <strong>없거나 볼 수 없는 공지예요</strong>
            <p className="muted">지워졌거나, 다른 부서 공지일 수 있어요.</p>
          </div>
        )}
        {editorEl}
      </div>
    );
  }

  // ── 목록: 고정 공지는 큰 카드, 나머지는 한 줄씩 ──
  return (
    <div className="tt-page nt-page">
      <PageHead title="공지" proto={false} sub="전체 공지는 관리자가, 부서 공지는 그 부서 사람이 써요. 필독 공지는 누가 아직 안 읽었는지 볼 수 있어요.">
        {canWriteAny && (
          <button type="button" className="primary" onClick={() => setEditor({})}>
            ＋ 공지 쓰기
          </button>
        )}
      </PageHead>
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
        <p className="muted">불러오는 중…</p>
      ) : notices.length === 0 ? (
        <div className="nt-empty">
          <strong>아직 공지가 없어요</strong>
          <p className="muted">{canWriteAny ? '＋ 공지 쓰기로 첫 공지를 올려 보세요.' : '공지가 올라오면 여기에 보여요.'}</p>
        </div>
      ) : list.length === 0 ? (
        <div className="nt-empty">
          <strong>이 목록에는 공지가 없어요</strong>
        </div>
      ) : (
        <>
          {pinned.length > 0 && (
            <div className="nt-heroes">
              {pinned.map((n) => (
                <button key={n.id} type="button" className={`nt-hero ${n.forMe && !n.read ? 'nt-unread' : ''}`} onClick={() => open(n.id)}>
                  <span className="nt-hero-tags">
                    <small className="tt-tag">고정</small>
                    {n.must && <small className="tt-tag red">필독</small>}
                    <small className="nt-scope">{scopeLabel(n)} 공지</small>
                    {n.forMe && !n.read && <small className="nt-new">안 읽음</small>}
                  </span>
                  <strong className="nt-hero-title">{n.title}</strong>
                  {n.body && <span className="nt-hero-body">{n.body}</span>}
                  <span className="nt-hero-foot">
                    <span className="muted">
                      {n.author?.nickname ?? '(나간 사람)'} · {shortDate(n.createdAt)}
                      {n.fileIds.length > 0 && ` · 첨부 ${n.fileIds.length}`}
                    </span>
                    <span className="nt-hero-read">
                      <span className="nt-mini-bar">
                        <span style={{ width: `${n.total ? (n.readCount / n.total) * 100 : 0}%` }} />
                      </span>
                      {n.readCount}/{n.total}명 읽음
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {rest.length > 0 && (
            <ul className="nt-list">
              {rest.map((n) => (
                <li key={n.id}>
                  <button type="button" className={n.forMe && !n.read ? 'nt-unread' : ''} onClick={() => open(n.id)}>
                    <span className="nt-list-title">
                      {n.forMe && !n.read ? <i className="nt-dot" aria-label="안 읽음" /> : <i className="nt-dot off" aria-hidden="true" />}
                      {n.must && <small className="tt-tag red">필독</small>}
                      <span>{n.title}</span>
                      {n.fileIds.length > 0 && <small className="muted nt-clip">첨부 {n.fileIds.length}</small>}
                    </span>
                    <span className="nt-list-meta muted">
                      <span>{scopeLabel(n)}</span>
                      <span>{n.author?.nickname ?? '(나간 사람)'}</span>
                      <span>{shortDate(n.createdAt)}</span>
                      <span>
                        {n.readCount}/{n.total}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {editorEl}
    </div>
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
          <span className="nt-hero-tags">
            {n.pinned && <small className="tt-tag">고정</small>}
            {n.must && <small className="tt-tag red">필독</small>}
            <small className="nt-scope">{scopeLabel(n)} 공지</small>
          </span>
          <h1>{n.title}</h1>
        </div>
        {n.canEdit && (
          <div className="nt-actions">
            <button type="button" className="nt-act" disabled={busy} onClick={() => run(() => noticeApi.update(token, n.id, bodyOf(n, { pinned: !n.pinned })), n.pinned ? '고정을 풀었어요.' : '맨 위에 고정했어요.')}>
              {n.pinned ? '고정 해제' : '고정'}
            </button>
            <button type="button" className="nt-act" disabled={busy} onClick={onEdit}>
              고치기
            </button>
            <button type="button" className="nt-act danger" disabled={busy} onClick={() => setConfirming(true)}>
              지우기
            </button>
          </div>
        )}
      </div>
      <p className="muted nt-meta">
        {n.author ? `${n.author.nickname}${n.author.department ? ` · ${n.author.department}` : ''}` : '(나간 사람)'} · {dateLabel(day(n.createdAt))} {n.createdAt.slice(11, 16)}
        {n.updatedAt !== n.createdAt && ' · 수정됨'}
      </p>
      {n.body ? <div className="nt-article-body">{n.body}</div> : <p className="muted nt-article-body">(내용 없음)</p>}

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
