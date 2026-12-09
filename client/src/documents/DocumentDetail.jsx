import { useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { emitAck } from '../lib/socket.js';
import { cleanName } from '../chat/roomTitle.js';
import Dialog from '../components/common/Dialog.jsx';
import FileCard from '../components/messages/FileCard.jsx';
import Markdown from '../components/common/Markdown.jsx';
import { docApi, docCard, dueLeft, dueTone, dotDate, md, STATUSES, DONE, DIR_LABEL, DOC_LIMITS } from './docStore.js';
import { renderDocPages, downloadDocPdf } from './docPdf.js';

// 공문 자세히 (공문 화면 오른쪽)
// - 위: 수신/발신 · 문서번호 · 상태 단계 (고칠 수 있으면 눌러서 바꿈)
// - 정보: 상대 기관 · 상대 문서번호 · 날짜 · 회신 기한(D-day) · 담당 · 등록
// - 묶음: 회신하는 원문 / 이 공문의 회신들, "회신 쓰기"
// - 본문 · 첨부 · 할 일(고치기 · 공문 서식 PDF · 채팅 공유 · 지우기) · 검토 의견과 기록
export default function DocumentDetail({ doc, chatRooms, onOpen, onEdit, onReply, onBack, toast }) {
  const { token, user } = useAuth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [askDelete, setAskDelete] = useState(false);
  const [shareRoom, setShareRoom] = useState('');
  const [pdf, setPdf] = useState(null); // { pages, urls }

  const run = async (label, fn, ok) => {
    setBusy(label);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (err) {
      toast(err.message);
    }
    setBusy('');
  };

  const steps = STATUSES[doc.dir];
  const at = steps.indexOf(doc.status);
  const sent = doc.dir === 'out' && doc.status === '발송완료';
  const comments = doc.notes.filter((n) => n.kind === 'comment').length;

  const openPdf = () =>
    run('pdf', async () => {
      const names = await Promise.all(doc.fileIds.map((id) => api(`/drive/files/${id}`, { token }).then((d) => d.file.name).catch(() => `첨부 ${id}`)));
      const pages = renderDocPages(doc, names);
      setPdf({ pages, urls: pages.map((c) => c.toDataURL('image/png')) });
    });

  return (
    <article className="dc-detail">
      {onBack && (
        <button type="button" className="dc-back" onClick={onBack}>
          ← 목록
        </button>
      )}
      <div className="dc-detail-top">
        {onBack && (
          <button type="button" className="dc-close" onClick={onBack} aria-label="닫고 목록 넓게 보기" title="닫기">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        <span className={`dc-dir ${doc.dir}`}>{DIR_LABEL[doc.dir]}</span>
        <span className="dc-no">{doc.docNo}</span>
        <ol className="dc-steps" aria-label="처리 상태">
          {steps.map((s, i) => (
            <li key={s} className={`${i < at ? 'past' : ''} ${i === at ? 'now' : ''}`}>
              <button type="button" disabled={!doc.canEdit || i === at || Boolean(busy)} onClick={() => run('status', () => docApi.status(token, doc.id, s), s === '발송완료' && doc.replyTo ? '발송했어요. 원문 공문도 처리완료로 바꿨어요.' : `${s}(으)로 바꿨어요.`)} title={doc.canEdit ? `${s}(으)로 바꾸기` : ''}>
                {s}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <h2 className="dc-title">{doc.title}</h2>

      <dl className="dc-facts">
        <dt>{doc.dir === 'in' ? '보낸 곳' : '받는 곳'}</dt>
        <dd>
          {doc.org}
          {doc.orgRef && <small className="muted"> · {doc.orgRef}</small>}
          {doc.cc && <small className="muted"> · 참조 {doc.cc}</small>}
        </dd>
        <dt>{doc.dir === 'in' ? '받은 날' : '시행일'}</dt>
        <dd>
          {dotDate(doc.docDate)}
          {doc.sentAt && <small className="muted"> · 발송 {md(doc.sentAt.slice(0, 10))} {doc.sentAt.slice(11, 16)}</small>}
          {doc.doneAt && doc.dir === 'in' && <small className="muted"> · 처리 {md(doc.doneAt.slice(0, 10))}</small>}
        </dd>
        {doc.dueDate && (
          <>
            <dt>회신 기한</dt>
            <dd>
              {dotDate(doc.dueDate)} {dueLeft(doc) && <span className={`dc-due plain ${dueTone(doc)}`}>{dueLeft(doc)}</span>}
            </dd>
          </>
        )}
        <dt>담당</dt>
        <dd>{doc.assignee ? `${doc.assignee.nickname}${doc.department ? ` · ${doc.department}` : ''}` : doc.department ? `${doc.department} (담당자 미정)` : <span className="muted">정하지 않음</span>}</dd>
        <dt>등록</dt>
        <dd>
          {doc.createdBy?.nickname ?? '(알 수 없음)'} <small className="muted">· {md(doc.createdAt.slice(0, 10))} {doc.createdAt.slice(11, 16)}</small>
        </dd>
      </dl>

      {(doc.original || doc.replies.length > 0 || doc.dir === 'in') && (
        <div className="dc-thread">
          {doc.original && (
            <button type="button" className="dc-link" onClick={() => onOpen(doc.original.id)}>
              <span className="dc-dir in">원문</span>
              <span>
                {doc.original.docNo} · {doc.original.title}
              </span>
              <em>{doc.original.status}</em>
            </button>
          )}
          {doc.replies.map((r) => (
            <button key={r.id} type="button" className="dc-link" onClick={() => onOpen(r.id)}>
              <span className="dc-dir out">회신</span>
              <span>
                {r.docNo} · {r.title}
              </span>
              <em>{r.status}</em>
            </button>
          ))}
          {doc.dir === 'in' && (
            <button type="button" className="dc-btn soft small" onClick={() => onReply(doc)}>
              ＋ 회신 쓰기
            </button>
          )}
        </div>
      )}

      {doc.body ? <Markdown text={doc.body} className="dc-body" /> : <p className="muted dc-body">(내용 없음)</p>}
      {doc.fileIds.length > 0 && (
        <ul className="dc-files">
          {doc.fileIds.map((id) => (
            <li key={id}>
              <FileCard fileId={id} />
            </li>
          ))}
        </ul>
      )}

      <div className="dc-actions">
        {doc.canEdit && !sent && (
          <button type="button" className="dc-btn" onClick={() => onEdit(doc)}>
            고치기
          </button>
        )}
        {doc.dir === 'out' && (
          <button type="button" className="dc-btn" onClick={openPdf} disabled={Boolean(busy)}>
            {busy === 'pdf' ? '만드는 중…' : '공문 서식 PDF'}
          </button>
        )}
        <span className="dc-share">
          <select value={shareRoom} onChange={(e) => setShareRoom(e.target.value)} aria-label="공유할 채팅방">
            <option value="">채팅방에 공유…</option>
            {chatRooms.map((r) => (
              <option key={r.id} value={r.id}>
                # {cleanName(r.name)}
              </option>
            ))}
          </select>
          {shareRoom && (
            <button
              type="button"
              className="dc-btn primary small"
              disabled={Boolean(busy)}
              onClick={() =>
                run('share', async () => {
                  const r = await emitAck('message:send-card', { roomId: Number(shareRoom), card: docCard(doc, user) });
                  if (!r.ok) throw new Error(r.message);
                  setShareRoom('');
                }, '채팅방에 공유했어요.')
              }
            >
              보내기
            </button>
          )}
        </span>
        {doc.canDelete &&
          (askDelete ? (
            <span className="dc-confirm">
              {doc.replies.length > 0 ? '회신 공문은 남아요. 지울까요?' : '지울까요?'}
              <button type="button" className="dc-btn danger small" onClick={() => run('del', () => docApi.remove(token, doc.id).then(() => onBack?.()), `${doc.docNo} 을 지웠어요.`)} disabled={Boolean(busy)}>
                지우기
              </button>
              <button type="button" className="dc-btn ghost small" onClick={() => setAskDelete(false)}>
                그만두기
              </button>
            </span>
          ) : (
            <button type="button" className="dc-btn ghost danger-text" onClick={() => setAskDelete(true)}>
              지우기
            </button>
          ))}
      </div>

      <section className="dc-notes" aria-label="검토 의견과 기록">
        <h3>
          검토 의견 <span className="dc-count">{comments}</span>
        </h3>
        <ol className="dc-timeline">
          {doc.notes.map((n) => (
            <li key={n.id} className={n.kind}>
              {n.kind === 'comment' ? (
                <>
                  <span className="dc-avatar" aria-hidden="true">
                    {(n.user?.nickname ?? '?').slice(0, 1)}
                  </span>
                  <div className="dc-note-body">
                    <div className="dc-note-head">
                      <strong>{n.user?.nickname ?? '(알 수 없음)'}</strong>
                      <small>
                        {md(n.createdAt.slice(0, 10))} {n.createdAt.slice(11, 16)}
                      </small>
                      {n.canDelete && (
                        <button type="button" className="dc-note-del" onClick={() => run('note', () => docApi.removeNote(token, n.id))} aria-label="의견 지우기">
                          지우기
                        </button>
                      )}
                    </div>
                    <p>{n.body}</p>
                  </div>
                </>
              ) : (
                <span className="dc-event">
                  <i aria-hidden="true" />
                  {n.user?.nickname ?? ''} {n.body}
                  <small>
                    {md(n.createdAt.slice(0, 10))} {n.createdAt.slice(11, 16)}
                  </small>
                </span>
              )}
            </li>
          ))}
        </ol>
        <form
          className="dc-note-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) return;
            run('note', async () => {
              await docApi.note(token, doc.id, note);
              setNote('');
            });
          }}
        >
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={DOC_LIMITS.note} placeholder="검토 의견을 남겨 주세요 (담당자 · 등록한 사람에게 알림)" aria-label="검토 의견" />
          <button type="submit" className="dc-btn primary small" disabled={!note.trim() || busy === 'note'}>
            남기기
          </button>
        </form>
      </section>

      {pdf && <PdfDialog doc={doc} pdf={pdf} onClose={() => setPdf(null)} />}
    </article>
  );
}

// 공문 서식 미리보기 + PDF 내려받기
function PdfDialog({ doc, pdf, onClose }) {
  return (
    <Dialog title={`${doc.docNo} 공문 서식`} onClose={onClose} wide className="dc-pdf-dialog">
      <div className="dc-pdf-pages">
        {pdf.urls.map((u, i) => (
          <img key={i} src={u} alt={`${i + 1}쪽`} />
        ))}
      </div>
      <div className="dc-footer">
        {doc.status !== DONE.out && <span className="muted dc-pdf-note">작성중인 공문이라 아래 칸에 &quot;발송 전&quot;이 적혀 있어요.</span>}
        <button type="button" className="dc-btn ghost" onClick={onClose}>
          닫기
        </button>
        <button type="button" className="dc-btn primary" onClick={() => downloadDocPdf(doc, pdf.pages)}>
          PDF 내려받기
        </button>
      </div>
    </Dialog>
  );
}
