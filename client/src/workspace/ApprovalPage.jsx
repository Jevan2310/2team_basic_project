import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { emitAck } from '../lib/socket.js';
import ApprovalForm from './ApprovalForm.jsx';
import { useDemo } from './demoData.js';
import PdfPreviewDialog from './PdfPreview.jsx';
import { SignatureDialog, SignatureImage } from './Signature.jsx';
import { BOXES, FORMS, FORM_CATEGORIES, formsOf, boxOf, approvalCard, docFields, statusLabel, lineResults } from './approval.js';
import { createPortal } from 'react-dom';
import Icon from '../calendar/Icon.jsx';
import { Glyph } from '../components/drive/DriveIcon.jsx';
import Pager from '../components/common/Pager.jsx';
import { usePopover } from '../components/common/usePopover.js';
import { DateFilter, HeadButton } from '../documents/DocFilters.jsx';
import ApprovalGuide from './ApprovalGuide.jsx';
import './approval.css';
import {
  useApprovalList, useApprovalCounts, useApprovalDoc, useMySignature,
  createDoc, updateDoc, removeDoc, submitDoc, withdrawDoc, approveDoc, delegateDoc, rejectDoc, saveSignature,
} from './approvalApi.js';

// ── 전자결재 ── /w/approval  (A안 + C안 모션 · 2026-12-08 결정)
// 문서는 서버(D1)에 저장되고, 차례 · 권한 · 전결은 서버가 확인한다 (approvalApi.js).
// 기안자와 결재선에 든 사람만 문서를 볼 수 있다. 채팅의 결재 카드·홈에서 /w/approval?doc=문서번호 로 들어오면 그 문서를 연다.
// 열린 문서 = 주소의 ?doc= → 목록에서 누를 때마다 상세가 오른쪽에서 0.15초 밀려 들어오고, ✕ · Esc · 브라우저 뒤로로 닫는다.
// 목록: 넓을 때 10개 ‹ 1 2 3 ›, 문서를 열면 옆 목록 7개 ‹ ● ○ ›. 검색(제목 · 기안자 · 문서번호) · 양식 · 기간으로 걸러내기 (서버에서)
// 회수: 기안자는 진행 중이면 언제든 (결재가 시작됐으면 사유), 관리자는 남의 문서도 강제 회수 (사유) — 멈춘 결재 풀기
// 좁은 화면(860px 이하)에서는 상세가 전체 화면으로 덮고 ← 로 목록에 돌아간다.
// 개발 서버(npm run dev)에서만: 위쪽 "시연 계정"으로 테스트 계정을 바꿔 가며 기안 → 결재를 시연 (배포 화면에는 없음)
const md = (key) => {
  const [, m, d] = String(key).split('-').map(Number);
  return `${m}/${d}`;
};
const DEMO_ACCOUNTS = [
  ['test4', '최테스트 · 개발팀 사원'],
  ['test1', '김테스트 · 개발팀 팀장'],
  ['admin', '관리자 · 경영지원팀 팀장'],
  ['test2', '이테스트 · 디자인팀 사원'],
  ['test3', '박테스트 · 인사팀 사원'],
];

const BOARD_PER_PAGE = 10; // 넓은 목록
const SIDE_PER_PAGE = 7; // 문서를 연 옆 목록
const STATUS_TONE = { 진행: 'progress', 승인: 'done', 반려: 'rejected', 회수: 'muted', 임시: 'muted' };

export default function ApprovalPage({ rooms, toast }) {
  const { user, token, login } = useAuth();
  const mySig = useMySignature();
  const counts = useApprovalCounts();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const docId = params.get('doc');
  const [box, setBox] = useState('todo');
  const [editing, setEditing] = useState(null); // null | 'new' | 고칠 문서
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const [guide, setGuide] = useState(false);
  const [preview, setPreview] = useState(null); // 출력 미리보기할 문서
  const [seq, setSeq] = useState(0); // 누를 때마다 늘려서 같은 문서도 다시 밀려 들어오게
  const [withdrawing, setWithdrawing] = useState(false); // 회수 사유 칸 열림
  const [reason, setReason] = useState('');

  // 걸러내기 · 검색 · 페이지
  const [q, setQ] = useState('');
  const [qSent, setQSent] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQSent(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const [form, setForm] = useState('');
  const [range, setRange] = useState(null);
  const [anchor, setAnchor] = useState(0);
  const perPage = docId ? SIDE_PER_PAGE : BOARD_PER_PAGE;
  const [lastTotal, setLastTotal] = useState(null);
  const maxPage = lastTotal === null ? Infinity : Math.max(0, Math.ceil(lastTotal / perPage) - 1);
  const page = Math.min(Math.floor(anchor / perPage), maxPage);
  const { docs: list, total, loading: listLoading, error: listError } = useApprovalList(box, { q: qSent, form, from: range?.from, to: range?.to, offset: page * perPage, limit: perPage });
  if (!listLoading && total !== lastTotal) setLastTotal(total);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const refilter = (fn) => (v) => {
    fn(v);
    setAnchor(0);
  };
  const { doc: sel, error: selError } = useApprovalDoc(docId);

  // 카드·홈에서 ?doc= 로 들어오면 그 문서가 있는 결재함으로 (문서를 받은 뒤 한 번만 맞춘다. 목록에서 누른 문서는 건너뜀)
  const [opened, setOpened] = useState(null);
  if (docId && sel?.id === docId && opened !== docId) {
    setOpened(docId);
    setBox(boxOf(sel, user.id));
  }
  const missing = docId && selError?.status === 404;
  const open = Boolean(docId && sel?.id === docId);

  const resetDecision = () => {
    setComment('');
    setError('');
    setWithdrawing(false);
    setReason('');
  };
  // 문서 열기: 닫혀 있었으면 주소를 새로 쌓고(뒤로 = 닫기), 열려 있었으면 바꿔 끼운다
  const select = (id) => {
    setOpened(id);
    resetDecision();
    setSeq((n) => n + 1);
    setParams({ doc: id }, docId ? { replace: true, state: location.state } : { state: { apDoc: true } });
  };
  // 닫기: 우리가 쌓은 주소면 뒤로, 아니면(카드·홈에서 바로 들어옴) ?doc= 만 지운다
  const close = () => {
    resetDecision();
    if (location.state?.apDoc) navigate(-1);
    else setParams({}, { replace: true });
  };
  const changeBox = (key) => {
    setBox(key);
    setAnchor(0);
    resetDecision();
    if (docId) setParams({}, { replace: true });
  };

  // Esc 로 닫기 (창이 떠 있을 때는 창이 먼저)
  const dialogOpen = Boolean(editing || sigOpen || preview || guide);
  useEffect(() => {
    if (!docId || dialogOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // 서버 호출 공통: 실패하면 안내 글
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      return await fn();
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  // 임시저장 / 상신 (+ 고른 방에 결재 요청 카드). 반려 · 회수 문서는 고친 뒤 재상신
  const onSave = async (input, submit, roomId) => {
    const body = { form: input.form, title: input.title, values: input.values, line: input.line, roomId };
    let doc;
    try {
      if (input.id) {
        doc = await updateDoc(token, input.id, body);
        if (submit) doc = await submitDoc(token, input.id, { roomId });
      } else {
        doc = await createDoc(token, { ...body, submit });
      }
    } catch (err) {
      return { ok: false, message: err.message };
    }
    let sentTo = null;
    if (submit && roomId) {
      const sent = await emitAck('message:send-card', { roomId, card: approvalCard(doc, user) });
      if (sent.ok) sentTo = rooms.find((r) => r.id === roomId);
      else toast(`상신은 됐지만 카드를 못 보냈어요: ${sent.message}`);
    }
    // 저장한 문서가 보이는 결재함으로 (반려 문서를 임시저장하면 상태가 '반려' 그대로라 반려 함)
    setBox(doc.status === '진행' ? 'mine' : doc.status === '반려' ? 'rejected' : 'draft');
    setAnchor(0);
    select(doc.id);
    const resubmit = doc.history.at(-1)?.action === '재상신';
    toast(submit ? `${doc.title} — ${resubmit ? '재상신' : '상신'}했어요${sentTo ? ` · # ${sentTo.name} 에 카드를 보냈어요` : ''}` : '임시저장했어요');
    return { ok: true };
  };

  // 승인 · 전결 · 반려. 등록한 서명이 있으면 승인 · 전결에 자동으로 넣는다 (없으면 서명 없이). 그 순간의 이미지를 서버가 문서에 복사
  const decide = async (action) => {
    const body = { comment, useSignature: Boolean(mySig) };
    const fn = action === '승인' ? approveDoc : action === '전결' ? delegateDoc : rejectDoc;
    const d = await run(() => fn(token, sel.id, body));
    if (!d) return;
    resetDecision();
    const what = d.status === '진행' ? `승인했어요, 다음은 ${d.line[d.step]}` : d.status === '반려' ? '반려했어요' : d.final === '전결' ? `전결했어요 (남은 ${d.skipped.length}단계 생략)` : '최종 승인했어요';
    toast(`${d.title} — ${what}`);
  };

  // 반려 · 전결 · 회수 · 삭제는 확인 창을 한 번 거친다. 반려 · 전결은 의견부터 확인 (서버도 다시 확인)
  const ask = (action) => {
    if ((action === '반려' || action === '전결') && !comment.trim()) {
      setError(action === '반려' ? '반려 의견을 적어 주세요.' : '전결 사유를 적어 주세요.');
      commentRef.current?.focus();
      return;
    }
    setError('');
    setConfirm(action);
  };
  const confirmed = () => {
    const action = confirm;
    setConfirm(null);
    if (action === '반려' || action === '전결') decide(action);
    else if (action === '회수') withdraw(sel);
    else if (action === '삭제') removeDraft(sel);
  };

  const removeDraft = async (doc) => {
    if ((await run(() => removeDoc(token, doc.id))) === null) return;
    close();
    toast('임시 문서를 지웠어요');
  };
  // 회수: 기안자는 1차 차례면 바로, 결재가 시작됐으면 사유. 관리자 강제 회수는 사유 필수
  const needReason = (doc) => !doc.can.withdraw || doc.step > 1;
  const withdraw = async (doc) => {
    if (needReason(doc) && !withdrawing) return setWithdrawing(true);
    if (needReason(doc) && !reason.trim()) return setError('회수 사유를 적어 주세요.');
    const d = await run(() => withdrawDoc(token, doc.id, reason.trim()));
    if (!d) return;
    resetDecision();
    if (d.drafterId === user.id) setBox('draft');
    toast(d.drafterId === user.id ? `${d.title} — 회수했어요. 고쳐서 다시 상신할 수 있어요` : `${d.title} — 강제 회수했어요. 기안자에게 알림이 갔어요`);
  };

  const onSignature = async (dataUrl) => {
    try {
      await saveSignature(token, dataUrl);
    } catch (err) {
      toast(err.message);
      return;
    }
    toast(dataUrl ? '서명을 저장했어요. 다음 승인부터 자동으로 들어가요' : '서명을 지웠어요. 이미 결재한 문서의 서명은 그대로예요');
  };

  const switchAccount = async (username) => {
    try {
      await login(username, 'test1234');
      if (docId) setParams({}, { replace: true });
      resetDecision();
      toast(`${username} 계정으로 바꿨어요 (시연)`);
    } catch (err) {
      toast(`계정을 못 바꿨어요: ${err.message}`);
    }
  };

  const pdfSaved = (r) => toast(`${r.name} 저장했어요 (A4 ${r.pages}쪽)`);
  const can = sel?.can ?? {};
  const remain = sel ? sel.line.length - 1 - sel.step : 0;
  const mine = sel?.drafterId === user.id;
  const printable = sel && (mine || sel.status === '승인');
  const filtered = Boolean(qSent || form || range);
  const boxLabel = BOXES.find((b) => b.key === box)?.label ?? '';

  return (
    <div className={`tt-page ap-page ${open ? 'has-sel' : ''}`}>
      <header className="ap-head">
        <h1>전자결재</h1>
        <button type="button" className="ap-iconbtn" onClick={() => setGuide(true)} aria-label="전자결재 사용법" data-tip="사용법">
          <Icon name="help" size={20} />
        </button>
        <div className="ap-tools">
          {import.meta.env.DEV && (
            <select className="ap-viewer" value="" onChange={(e) => e.target.value && switchAccount(e.target.value)} title="개발 서버에서만 보여요. 테스트 계정으로 다시 로그인해요" aria-label="시연 계정 바꾸기">
              <option value="">시연 계정: {user.nickname}</option>
              {DEMO_ACCOUNTS.filter(([, label]) => !label.startsWith(user.nickname)).map(([u, label]) => (
                <option key={u} value={u}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <label className="ap-search">
            <Glyph name="search" size={18} />
            <input value={q} onChange={(e) => refilter(setQ)(e.target.value)} placeholder="결재 문서 검색" aria-label="결재 문서 검색 (제목 · 기안자 · 문서번호)" />
          </label>
          <button type="button" className="ap-btn" onClick={() => setSigOpen(true)}>
            내 서명{mySig ? '' : ' 등록'}
          </button>
          <button type="button" className="ap-btn primary" onClick={() => setEditing('new')}>
            ＋ 기안 작성
          </button>
        </div>
      </header>

      {missing && <p className="ap-missing">{docId} 문서를 열 수 없어요. 기안자와 결재선에 든 사람만 볼 수 있어요.</p>}

      <div className="ap-filters">
        <div className="ap-seg" role="tablist" aria-label="결재함">
          {BOXES.map((b) => (
            <button key={b.key} type="button" role="tab" aria-selected={box === b.key} className={box === b.key ? 'on' : ''} onClick={() => changeBox(b.key)}>
              {b.label}
              {b.key !== 'done' && b.key !== 'rejected' && counts[b.key] > 0 && <small>{counts[b.key]}</small>}
            </button>
          ))}
        </div>
        <span className="ap-filter-btns">
          <FormFilter value={form} onChange={refilter(setForm)} />
          <DateFilter value={range} onChange={refilter(setRange)} label="기간" className="ap-fbtn" />
        </span>
      </div>
      {(form || range) && (
        <div className="dcf-chips ap-chips">
          {form && (
            <button type="button" className="dcf-chip" onClick={() => refilter(setForm)('')}>
              {FORMS[form].label} ✕
            </button>
          )}
          {range && (
            <button type="button" className="dcf-chip" onClick={() => refilter(setRange)(null)}>
              {range.label} ✕
            </button>
          )}
        </div>
      )}

      <div className="ap-split">
        <div className="ap-list" aria-label={`${boxLabel} 목록`}>
          {listError && <p className="form-error ap-list-msg">{listError}</p>}
          {!listError && list.length === 0 && (
            <div className="ap-none">
              <span className="ap-none-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5M9 14l2 2 4-4" />
                </svg>
              </span>
              <strong>{listLoading ? '불러오는 중…' : filtered ? '고른 조건에 맞는 결재 문서가 없어요' : `${boxLabel} 문서가 없어요`}</strong>
            </div>
          )}
          <ul className={list.length === 0 ? 'empty' : ''}>
            {list.map((d, i) => (
              <li key={d.id}>
                <button
                  type="button"
                  className={`ap-row ${docId === d.id ? 'on' : ''}`}
                  aria-current={docId === d.id ? 'true' : undefined}
                  onClick={() => {
                    setAnchor(page * perPage + i);
                    select(d.id);
                  }}
                >
                  <span className="ap-r-kind">
                    {FORMS[d.form].category} · {FORMS[d.form].label}
                  </span>
                  <span className={`ap-r-status ${STATUS_TONE[d.status] ?? ''}`}>{statusLabel(d)}</span>
                  <strong className="ap-r-title">{d.title}</strong>
                  <span className="ap-r-meta">
                    {d.drafter} · {md(d.date)} · <span className="ap-r-no">{d.id}</span>
                  </span>
                  {d.status === '진행' && <span className={`ap-r-turn ${d.can?.approve ? 'me' : ''}`}>{d.can?.approve ? '내 차례' : `${d.line[d.step]} 차례`}</span>}
                </button>
              </li>
            ))}
          </ul>
          <Pager page={Math.min(page, pages - 1)} pages={pages} onChange={(n) => setAnchor(n * perPage)} variant={open ? 'dots' : 'numbers'} label="결재 문서 페이지" />
        </div>

        {open ? (
          <article key={`${sel.id}-${seq}`} className="ap-detail" aria-label={`${sel.title} 문서`}>
            <div className="ap-detail-top">
              <button type="button" className="ap-back" onClick={close}>
                ← 목록
              </button>
              <small className="ap-detail-kind">
                {FORMS[sel.form].category} · {FORMS[sel.form].label} · {sel.id}
              </small>
              <button type="button" className="ap-close" onClick={close} aria-label="문서 닫기" title="닫기 (Esc)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <h2 className="ap-title">{sel.title}</h2>
            {sel.form === 'vacation' && <LeaveLine />}

            <Summary doc={sel} remain={remain} myTurn={can.approve} />

            {sel.status !== '임시' && <StepDots doc={sel} />}

            <dl className="ap-facts">
              <dt>기안자</dt>
              <dd>{personText(sel, 0)}</dd>
              <dt>기안일</dt>
              <dd>{sel.date}</dd>
              {docFields(sel.form, sel.values).map(([k, v]) => (
                <Row key={k} k={k} v={v} />
              ))}
            </dl>

            {FORMS[sel.form].note && <p className="ap-form-note">{FORMS[sel.form].note}</p>}

            {sel.final === '전결' && <DelegationNote doc={sel} />}

            {sel.status === '반려' && (
              <p className="ap-reject-note">
                <strong>반려 의견</strong> {sel.history.findLast((h) => h.action === '반려')?.comment}
              </p>
            )}

            <section className="ap-hist" aria-label="처리 이력">
              <h3>처리 이력</h3>
              <ol className="ap-history">
                {sel.history.map((h, i) => (
                  <li key={i}>
                    <span className={`ap-act ap-act-${h.action.replace(' ', '')}`}>{h.action}</span>
                    <strong>{h.who}</strong>
                    {h.title && <small className="muted">{h.title}</small>}
                    <small className="muted">{h.at}</small>
                    {h.comment && <p>{h.comment}</p>}
                    {h.rule && <p className="muted">적용 규칙: {h.rule}</p>}
                    {typeof h.signature === 'string' && <SignatureImage src={h.signature} alt={`${h.who} 서명 (처리 당시)`} small />}
                  </li>
                ))}
              </ol>
            </section>

            {can.approve && (
              <div className="ap-decide">
                <label className="ap-field">
                  <span className="ap-field-l">
                    의견 <small>반려 · 전결할 때는 꼭 적어 주세요</small>
                  </span>
                  <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={300} />
                </label>
                {error && <p className="form-error">{error}</p>}
                <div className="ap-bar">
                  <span className="muted ap-sig-note">
                    {mySig ? (
                      <>
                        <SignatureImage src={mySig} alt={`${user.nickname} 등록한 서명`} small /> 승인하면 등록한 서명이 들어가요
                      </>
                    ) : (
                      <>
                        서명 없이 승인돼요 ·{' '}
                        <button type="button" className="link-button" onClick={() => setSigOpen(true)}>
                          서명 등록
                        </button>
                      </>
                    )}
                  </span>
                  {can.delegate && (
                    <button type="button" className="ap-btn" onClick={() => decide('전결')} disabled={busy} title={`팀장 전결: 남은 ${remain}단계를 생략하고 바로 완료돼요 (의견 필요)`}>
                      전결
                    </button>
                  )}
                  <button type="button" className="ap-btn danger-line" onClick={() => decide('반려')} disabled={busy}>
                    반려
                  </button>
                  <button type="button" className="ap-btn primary" onClick={() => decide('승인')} disabled={busy}>
                    {sel.step === sel.line.length - 1 ? '최종 승인' : '승인'}
                  </button>
                </div>
              </div>
            )}

            {!can.approve && (can.withdraw || can.forceWithdraw || can.edit || printable) && (
              <div className="ap-owner">
                {withdrawing && (
                  <label className="ap-field ap-withdraw">
                    <span className="ap-field-l">
                      {can.forceWithdraw ? '강제 회수 사유' : '회수 사유'} <small>{can.forceWithdraw ? '기안자 · 결재자에게 알림이 가요' : '이미 결재가 시작돼서 사유가 필요해요'}</small>
                    </span>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus placeholder={can.forceWithdraw ? '예: 2차 결재자 장기 휴가' : '예: 금액을 고쳐 다시 올릴게요'} />
                  </label>
                )}
                <div className="ap-bar">
                  <span className="muted">{ownerNote(sel, can, mine)}</span>
                  {can.remove && (
                    <button type="button" className="ap-btn ghost danger-text" onClick={() => removeDraft(sel)} disabled={busy}>
                      삭제
                    </button>
                  )}
                  {withdrawing && (
                    <button type="button" className="ap-btn ghost" onClick={() => setWithdrawing(false)} disabled={busy}>
                      그만두기
                    </button>
                  )}
                  {(can.withdraw || can.forceWithdraw) && (
                    <button type="button" className="ap-btn danger-line" onClick={() => withdraw(sel)} disabled={busy}>
                      {can.forceWithdraw ? '강제 회수' : '회수'}
                    </button>
                  )}
                  {printable && (
                    <button type="button" className="ap-btn" onClick={() => setPreview(sel)}>
                      출력
                    </button>
                  )}
                  {can.edit && (
                    <button type="button" className="ap-btn primary" onClick={() => setEditing(sel)}>
                      {sel.status === '임시' ? '편집 · 상신' : '고쳐서 재상신'}
                    </button>
                  )}
                </div>
                {error && <p className="form-error">{error}</p>}
              </div>
            )}
          </article>
        ) : null}
      </div>

      {editing && <ApprovalForm doc={editing === 'new' ? null : editing} rooms={rooms} onSave={onSave} onClose={() => setEditing(null)} onSampleSaved={pdfSaved} />}
      {sigOpen && <SignatureDialog key={user.id} name={user.nickname} current={mySig} onSave={onSignature} onClose={() => setSigOpen(false)} />}
      {confirm && sel && (
        <Dialog title={confirm === '삭제' ? '임시 문서 지우기' : `문서 ${confirm}`} onClose={() => setConfirm(null)}>
          <p>
            <strong>{sel.title}</strong> {confirmText(confirm, sel, remain)}
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)}>취소</button>
            <button type="button" className={confirm === '반려' || confirm === '삭제' ? 'danger-fill' : 'primary'} onClick={confirmed} disabled={busy}>
              {confirm === '삭제' ? '지우기' : confirm}
            </button>
          </div>
        </Dialog>
      )}
      {preview && <PdfPreviewDialog doc={preview} onClose={() => setPreview(null)} onSaved={pdfSaved} />}
      {guide && <ApprovalGuide onClose={() => setGuide(false)} />}
    </div>
  );
}

// 양식으로 걸러내기: 카테고리별 양식 목록에서 하나 (공문 걸러내기와 같은 작은 창)
function FormFilter({ value, onChange }) {
  const p = usePopover({ width: 240, height: 360 });
  const pick = (k) => {
    onChange(k);
    p.close();
  };
  return (
    <>
      <HeadButton p={p} label="양식" active={Boolean(value)} className="ap-fbtn" />
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="dcf-pop" role="dialog" aria-label="양식으로 걸러내기" style={p.style}>
            <ul className="dcf-list">
              <li>
                <button type="button" className={!value ? 'on' : ''} onClick={() => pick('')}>
                  모든 양식
                </button>
              </li>
              {FORM_CATEGORIES.map((cat) => (
                <li key={cat} className="dcf-group">
                  <small>{cat}</small>
                  {formsOf(cat).map((k) => (
                    <button key={k} type="button" className={value === k ? 'on' : ''} onClick={() => pick(k)}>
                      <span>{FORMS[k].label}</span>
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}

// 연차 한 줄 (A안 모양 · 2026-12-08 결정): 휴가 신청 문서일 때만 문서 제목 아래에. 연차 수는 아직 시연 값
function LeaveLine() {
  const { state } = useDemo();
  const { total, used } = state.leave;
  return (
    <p className="ap-leave-line muted">
      남은 연차 <b className="ap-leave-left">{total - used}일</b> / {total}일
      {import.meta.env.DEV && <span className="tt-proto">시연</span>}
    </p>
  );
}

// 상세 맨 위 한 줄 요약 띠 (A안): 앞의 상태만 굵게 색, 나머지는 회색
function summaryParts(doc, remain, myTurn) {
  if (doc.status === '진행') return ['진행 중', `${doc.step}차 ${doc.line[doc.step]}${myTurn ? '(나)' : ''} 차례${remain > 0 ? ` · 남은 ${remain}단계` : ' · 마지막 단계'}`];
  if (doc.status === '승인') return doc.final === '전결' ? ['전결 완료', `남은 ${doc.skipped?.length ?? 0}단계 생략`] : ['최종 승인 완료', ''];
  if (doc.status === '반려') return ['반려', doc.line[doc.step]];
  if (doc.status === '회수') return ['회수', '고쳐서 다시 상신할 수 있어요'];
  return ['임시저장', '아직 상신하지 않았어요'];
}
function Summary({ doc, remain, myTurn }) {
  const [head, rest] = summaryParts(doc, remain, myTurn);
  return (
    <p className={`ap-summary ap-summary-${doc.status}`}>
      <b>{head}</b>
      {rest && <span> · {rest}</span>}
    </p>
  );
}

// 확인 창 본문
function confirmText(action, doc, remain) {
  if (action === '반려') return '문서를 반려할까요? 기안자에게 돌아가고, 기안자가 고쳐서 다시 상신해야 해요.';
  if (action === '전결') return `문서를 전결할까요? 남은 ${remain}단계를 생략하고 바로 완료돼요. 되돌릴 수 없어요.`;
  if (action === '회수') return '문서를 회수할까요? 임시 · 회수 결재함으로 옮겨지고, 고쳐서 다시 상신할 수 있어요.';
  return '임시 문서를 지울까요? 되돌릴 수 없어요.';
}

// 결재선 칸 시각은 짧게: 2026-12-07 17:41 → 12/7 17:41 (전체 시각은 마우스를 올리면)
const shortAt = (at) => String(at).replace(/^\d{4}-0?(\d{1,2})-0?(\d{1,2})/, '$1/$2');

// 내 기안 · 완료 문서 아래 버튼 줄의 안내
function ownerNote(doc, can, mine) {
  if (can.forceWithdraw) return `${doc.step}차 ${doc.line[doc.step]} 차례에서 진행 중 · 관리자는 강제 회수할 수 있어요`;
  if (can.withdraw) return doc.step > 1 ? `${doc.step}차 ${doc.line[doc.step]} 차례예요 · 회수하려면 사유가 필요해요` : '아직 아무도 처리하지 않았어요';
  if (doc.status === '임시') return '임시저장한 문서예요';
  if (can.edit) return `${doc.status}된 문서예요. 고쳐서 다시 상신할 수 있어요`;
  if (doc.status === '진행') return `지금은 ${doc.line[doc.step]} 차례예요`;
  return mine ? '내가 기안한 문서예요' : `완료된 문서예요 · ${statusLabel(doc)}`;
}

// 결재선 칸의 사람: 이름 · 부서 직책 (기안 · 지정 당시)
function personText(doc, i) {
  const u = doc.lineUsers?.[i];
  return u ? `${u.name} · ${u.dept ?? '부서 없음'} ${u.title ?? ''}`.trim() : doc.line[i];
}

// 결재선: 기안 → 1차 → 2차 … 점과 선 (A안). 칸마다 이름 · 결과 · 시각. 서명 그림은 처리 이력에만
function StepDots({ doc }) {
  const cells = lineResults(doc);
  return (
    <ol className="ap-dots" style={{ '--n': cells.length }}>
      {cells.map((c) => (
        <li key={c.step} className={`ap-dotcell ${c.state ?? ''}`}>
          <span className="ap-dot" aria-hidden="true" />
          <span className="ap-dotcell-who">
            {c.step === 0 ? '기안' : `${c.step}차`} · {c.who}
            {c.title && ` ${c.title}`}
          </span>
          <small className="ap-dotcell-result" title={c.at || undefined}>{c.at ? `${c.result} · ${shortAt(c.at)}` : c.result === '-' ? '대기 전' : c.result}</small>
        </li>
      ))}
    </ol>
  );
}

function DelegationNote({ doc }) {
  const d = doc.history.findLast((h) => h.action === '전결');
  if (!d) return null;
  return (
    <div className="ap-delegated">
      <strong>전결 완료</strong> {d.who}{d.title ? ` · ${d.title}` : ''} · {d.at}
      <p>사유: {d.comment}</p>
      <p className="muted">적용 규칙: {d.rule}</p>
      {doc.skipped?.length > 0 && <p className="muted">전결로 생략: {doc.skipped.join(', ')}</p>}
    </div>
  );
}

function Row({ k, v }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
}
