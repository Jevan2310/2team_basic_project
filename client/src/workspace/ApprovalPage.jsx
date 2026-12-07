import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { emitAck } from '../lib/socket.js';
import { useDemo } from './demoData.js';
import { PageHead } from './FeaturePages.jsx';
import ApprovalForm from './ApprovalForm.jsx';
import PdfPreviewDialog from './PdfPreview.jsx';
import { SignatureDialog, SignatureImage } from './Signature.jsx';
import { downloadPdf } from './approvalPdf.js';
import {
  BOXES, FORMS, VIEWERS, DELEGATION_RULES, boxList, isMyTurn, saveDoc, deleteDraft, approve, reject, delegate, delegationCheck,
  approvalCard, docFields, personLabel, statusLabel, lineResults, setSignature,
} from './approval.js';

// ── 전자결재 (시연 프로토타입) ── /w/approval
// 위쪽 "보는 사람"을 기안자 → 결재자로 바꿔 가며 작성 → 임시저장 → 상신 → 승인 · 전결 · 반려 → PDF 흐름을 보여 준다.
// 채팅의 결재 카드·홈에서 /w/approval?doc=문서번호 로 들어오면 그 문서를 연다.
// 차례·전결 규칙 확인은 화면(approval.js)에서만 한다. 실제 권한 검사는 서버 연동 단계에서.
const md = (key) => {
  const [, m, d] = String(key).split('-').map(Number);
  return `${m}/${d}`;
};
const statusClass = (doc) => `tt-status-${doc.status}`;

export default function ApprovalPage({ rooms, toast }) {
  const { user } = useAuth();
  const { state, setState } = useDemo();
  const viewer = state.approvalAs ?? '나';
  const mySig = state.signatures?.[viewer] ?? null;
  const [params, setParams] = useSearchParams();
  const wanted = params.get('doc');
  const [box, setBox] = useState('todo');
  const [selId, setSelId] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | 임시 문서
  const [comment, setComment] = useState('');
  const [useSig, setUseSig] = useState(false);
  const [error, setError] = useState('');
  const [sigOpen, setSigOpen] = useState(false);
  const [preview, setPreview] = useState(null); // PDF 미리보기할 문서

  const list = boxList(state.approvals, box, viewer);
  const sel = state.approvals.find((d) => d.id === selId) ?? list[0] ?? null;
  const left = state.leave.total - state.leave.used;

  // 카드·홈에서 ?doc= 로 들어오면 그 문서를 열고, 그 문서가 있는 결재함으로 (렌더 중에 한 번만 맞춘다)
  const [opened, setOpened] = useState(null);
  const missing = wanted && !state.approvals.some((d) => d.id === wanted);
  if (wanted && wanted !== opened) {
    setOpened(wanted);
    const doc = state.approvals.find((d) => d.id === wanted);
    if (doc) {
      setSelId(doc.id);
      const found = BOXES.find((b) => b.test(doc, viewer));
      if (found) setBox(found.key);
    }
  }
  // 직접 고르면 주소의 ?doc= 를 지운다 (같은 카드를 다시 눌러도 열리게)
  const clearWanted = () => {
    if (!wanted) return;
    setParams({}, { replace: true });
    setOpened(null);
  };
  const resetDecision = () => {
    setComment('');
    setUseSig(false);
    setError('');
  };

  const select = (id) => {
    clearWanted();
    setSelId(id);
    resetDecision();
  };

  const switchViewer = (name) => {
    clearWanted();
    setState((s) => ({ ...s, approvalAs: name }));
    setSelId(null);
    resetDecision();
  };

  // 임시저장 / 상신 (+ 고른 방에 결재 요청 카드)
  const onSave = async (input, submit, roomId) => {
    const result = saveDoc(state, input, viewer, submit);
    if (submit && roomId) {
      const sent = await emitAck('message:send-card', { roomId, card: approvalCard(result.doc, user) });
      if (!sent.ok) return sent;
    }
    setState(result.state);
    setBox(submit ? 'mine' : 'draft');
    select(result.doc.id);
    const room = roomId && rooms.find((r) => r.id === roomId);
    toast(submit ? `${result.doc.title} — 상신했어요${room ? ` · # ${room.name} 에 카드를 보냈어요` : ''} (시연)` : '임시저장했어요 (시연)');
    return { ok: true };
  };

  // 승인 · 전결 · 반려 (서명은 "이 서명 사용"을 체크했을 때만, 그 순간의 이미지를 문서에 복사)
  const decide = (action) => {
    const signature = useSig && mySig ? mySig : null;
    const result =
      action === '승인' ? approve(state, sel.id, viewer, comment, signature)
        : action === '전결' ? delegate(state, sel.id, viewer, comment, signature)
          : reject(state, sel.id, viewer, comment);
    if (result.error) return setError(result.error);
    setState(result.state);
    resetDecision();
    const d = result.doc;
    const what = d.status === '진행' ? `승인했어요, 다음은 ${d.line[d.step]}` : d.status === '반려' ? '반려했어요' : d.final === '전결' ? `전결했어요 (남은 ${d.skipped.length}단계 생략)` : '최종 승인했어요';
    toast(`${d.title} — ${what} (시연)`);
  };

  const removeDraft = (doc) => {
    setState((s) => deleteDraft(s, doc.id));
    setSelId(null);
    toast('임시 문서를 지웠어요 (시연)');
  };

  const saveSignature = (dataUrl) => {
    setState((s) => setSignature(s, viewer, dataUrl));
    if (!dataUrl) setUseSig(false);
    toast(dataUrl ? `${viewer} 서명을 저장했어요 (시연)` : `${viewer} 서명을 지웠어요. 이미 결재한 문서의 서명은 그대로예요 (시연)`);
  };

  const pdfSaved = (r) => toast(`${r.name} 저장했어요 (A4 ${r.pages}쪽)`);

  const dc = sel ? delegationCheck(sel, viewer) : null;
  const myTurn = sel && isMyTurn(sel, viewer);
  const hasRule = sel && DELEGATION_RULES.some((r) => r.forms.includes(sel.form));

  return (
    <div className="tt-page">
      <PageHead title="전자결재" sub="인사 · 총무 · 회계 · 영업 · 관리 양식. 채팅에서 /휴가 로 신청해도 여기에 보여요.">
        <label className="ap-viewer">
          보는 사람
          <select value={viewer} onChange={(e) => switchViewer(e.target.value)}>
            {VIEWERS.map((n) => (
              <option key={n} value={n}>
                {personLabel(n)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setSigOpen(true)}>내 서명{mySig ? '' : ' (없음)'}</button>
        <button type="button" className="primary" onClick={() => setEditing('new')}>＋ 기안 작성</button>
      </PageHead>

      {viewer === '나' && (
        <div className="tt-leave">
          <div>
            <strong>{left}일</strong>
            <span>남은 연차</span>
          </div>
          <div>
            <strong>{state.leave.used}일</strong>
            <span>사용</span>
          </div>
          <div>
            <strong>{state.leave.total}일</strong>
            <span>올해 연차</span>
          </div>
          <div className="tt-leave-bar">
            <span style={{ width: `${Math.min(100, (state.leave.used / state.leave.total) * 100)}%` }} />
          </div>
        </div>
      )}

      {missing && (
        <p className="ap-reject-note">
          <strong>{wanted}</strong> 문서는 이 브라우저의 시연 데이터에 없어요. 시연 데이터는 브라우저마다 따로 있고, 새로고침하면 처음으로 돌아가요.
        </p>
      )}

      <div className="tt-tabs">
        {BOXES.map((b) => (
          <button key={b.key} type="button" className={box === b.key ? 'active' : ''} onClick={() => { clearWanted(); setBox(b.key); setSelId(null); resetDecision(); }}>
            {b.label} {b.key !== 'done' && b.key !== 'rejected' && <small>{boxList(state.approvals, b.key, viewer).length}</small>}
          </button>
        ))}
      </div>

      <div className="tt-split">
        <ul className="tt-rows">
          {list.length === 0 && <li className="muted tt-empty">없어요</li>}
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" className={sel?.id === d.id ? 'active' : ''} onClick={() => select(d.id)}>
                <span>
                  <small className="tt-tag">{FORMS[d.form].category} · {FORMS[d.form].label}</small> {d.title}
                </span>
                <small className="muted">
                  {d.drafter} · {md(d.date)} · <span className={statusClass(d)}>{statusLabel(d)}</span>
                  {d.status === '진행' && ` · ${d.line[d.step]} 차례`}
                </small>
              </button>
            </li>
          ))}
        </ul>

        {sel && (
          <article className="tt-detail">
            <h2>
              <small className="tt-tag">{FORMS[sel.form].category} · {FORMS[sel.form].label}</small> {sel.title}{' '}
              <span className={`ap-badge ap-badge-${sel.status}${sel.final === '전결' ? ' ap-badge-전결' : ''}`}>{statusLabel(sel)}</span>
            </h2>

            {sel.status === '승인' && (
              <div className="tt-actions ap-pdf-actions">
                <span className="muted">완료된 문서예요 · {statusLabel(sel)}</span>
                <button type="button" onClick={() => setPreview(sel)}>PDF 미리보기</button>
                <button type="button" className="primary" onClick={() => downloadPdf(sel, null, { meName: user.nickname }).then(pdfSaved)}>PDF 저장</button>
              </div>
            )}

            {sel.status !== '임시' && <LineView doc={sel} />}

            <dl className="tt-fields">
              <dt>문서번호</dt>
              <dd>{sel.id}</dd>
              <dt>기안자</dt>
              <dd>{personLabel(sel.drafter)}</dd>
              <dt>기안일</dt>
              <dd>{sel.date}</dd>
              {docFields(sel.form, sel.values).map(([k, v]) => (
                <Row key={k} k={k} v={v} />
              ))}
            </dl>

            {FORMS[sel.form].note && <p className="ap-form-note">ℹ️ {FORMS[sel.form].note}</p>}

            {sel.final === '전결' && <DelegationNote doc={sel} />}

            {sel.status === '반려' && (
              <p className="ap-reject-note">
                <strong>반려 의견</strong> {sel.history.findLast((h) => h.action === '반려')?.comment}
              </p>
            )}

            <h3 className="ap-sub">처리 이력</h3>
            <ol className="ap-history">
              {sel.history.map((h, i) => (
                <li key={i}>
                  <span className={`ap-act ap-act-${h.action.replace(' ', '')}`}>{h.action}</span>
                  <strong>{h.who}</strong>
                  {h.title && <small className="muted">{h.title}</small>}
                  <small className="muted">{h.at}</small>
                  {h.comment && <p>{h.comment}</p>}
                  {h.rule && <p className="muted">적용 규칙: {h.rule}</p>}
                  {h.signature && <SignatureImage src={h.signature} alt={`${h.who} 서명 (처리 당시)`} small />}
                </li>
              ))}
            </ol>

            {myTurn && (
              <div className="ap-decide">
                <label>
                  의견 <small>(반려 · 전결할 때는 꼭 적어 주세요)</small>
                  <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={200} />
                </label>
                {mySig ? (
                  <label className="ap-sig-use">
                    <input type="checkbox" checked={useSig} onChange={(e) => setUseSig(e.target.checked)} />
                    <SignatureImage src={mySig} alt={`${viewer} 저장된 서명`} small />
                    <span>내 서명을 이 결재(승인 · 전결)에 사용하는 것에 동의해요</span>
                  </label>
                ) : (
                  <p className="muted ap-wait">
                    저장된 서명이 없어요. 서명 없이 결재하거나 <button type="button" className="link-button" onClick={() => setSigOpen(true)}>서명 등록</button> 후 결재하세요.
                  </p>
                )}
                {hasRule && dc.error && !dc.error.startsWith('마지막') && <p className="muted ap-wait">전결 불가: {dc.error}</p>}
                {!dc.error && <p className="ap-form-note">전결 가능: {dc.rule.label}. 전결하면 남은 {sel.line.length - 1 - sel.step}단계를 생략하고 바로 완료돼요.</p>}
                {error && <p className="form-error">{error}</p>}
                <div className="tt-actions">
                  <span className="muted">내 결재 차례예요 ({sel.step}차 / {sel.line.length - 1}차)</span>
                  <button type="button" onClick={() => decide('반려')}>반려</button>
                  {!dc.error && <button type="button" onClick={() => decide('전결')}>전결</button>}
                  <button type="button" className="primary" onClick={() => decide('승인')}>
                    {sel.step === sel.line.length - 1 ? '최종 승인' : '승인'}
                  </button>
                </div>
              </div>
            )}
            {sel.status === '진행' && !myTurn && (
              <p className="muted ap-wait">
                지금은 <strong>{sel.line[sel.step]}</strong> 차례예요. 위쪽 "보는 사람"을 바꿔 결재를 시연해 보세요.
              </p>
            )}
            {sel.status === '임시' && sel.drafter === viewer && (
              <div className="tt-actions">
                <span className="muted">임시저장한 문서예요</span>
                <button type="button" onClick={() => removeDraft(sel)}>삭제</button>
                <button type="button" className="primary" onClick={() => setEditing(sel)}>편집 · 상신</button>
              </div>
            )}
          </article>
        )}
      </div>

      {editing && (
        <ApprovalForm doc={editing === 'new' ? null : editing} viewer={viewer} rooms={rooms} onSave={onSave} onClose={() => setEditing(null)} onSampleSaved={pdfSaved} />
      )}
      {sigOpen && <SignatureDialog key={viewer} name={viewer} current={mySig} onSave={saveSignature} onClose={() => setSigOpen(false)} />}
      {preview && <PdfPreviewDialog doc={preview} onClose={() => setPreview(null)} onSaved={pdfSaved} />}
    </div>
  );
}

// 결재선: 기안 → 1차 → 2차 … 칸마다 결과 · 시각 · 처리 당시 서명 (전결로 생략된 칸은 따로 표시)
function LineView({ doc }) {
  return (
    <ol className="tt-line">
      {lineResults(doc).map((c) => (
        <li key={c.who} className={c.state}>
          <strong>{c.who}</strong>
          <small>{c.role}</small>
          {c.signature && <SignatureImage src={c.signature} alt={`${c.who} 서명`} small />}
          <small>{c.at ? `${c.result} · ${c.at}` : c.result}</small>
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
      <strong>전결 완료</strong> {personLabel(d.who)} · {d.at}
      <p>사유: {d.comment}</p>
      <p className="muted">적용 규칙: {d.rule}</p>
      {doc.skipped?.length > 0 && <p className="muted">전결로 생략: {doc.skipped.map(personLabel).join(', ')}</p>}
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
