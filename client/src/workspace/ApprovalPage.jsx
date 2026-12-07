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
import { BOXES, FORMS, boxOf, approvalCard, docFields, statusLabel, lineResults } from './approval.js';
import {
  useApprovalList, useApprovalCounts, useApprovalDoc, useMySignature,
  createDoc, updateDoc, removeDoc, submitDoc, withdrawDoc, approveDoc, delegateDoc, rejectDoc, saveSignature,
} from './approvalApi.js';

// ── 전자결재 ── /w/approval
// 문서는 서버(D1)에 저장되고, 차례 · 권한 · 전결은 서버가 확인한다 (approvalApi.js).
// 기안자와 결재선에 든 사람만 문서를 볼 수 있다. 채팅의 결재 카드·홈에서 /w/approval?doc=문서번호 로 들어오면 그 문서를 연다.
// 개발 서버(npm run dev)에서만: 위쪽 "시연 계정"으로 테스트 계정을 바꿔 가며 기안 → 결재를 시연 (배포 화면에는 없음)
const md = (key) => {
  const [, m, d] = String(key).split('-').map(Number);
  return `${m}/${d}`;
};
const statusClass = (doc) => `tt-status-${doc.status}`;
const DEMO_ACCOUNTS = [
  ['test4', '최테스트 · 개발팀 사원'],
  ['test1', '김테스트 · 개발팀 팀장'],
  ['admin', '관리자 · 경영지원팀 팀장'],
  ['test2', '이테스트 · 디자인팀 사원'],
  ['test3', '박테스트 · 인사팀 사원'],
];

export default function ApprovalPage({ rooms, toast }) {
  const { user, token, login } = useAuth();
  const { state } = useDemo();
  const mySig = useMySignature();
  const counts = useApprovalCounts();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('doc');
  const [box, setBox] = useState('todo');
  const [selId, setSelId] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | 고칠 문서
  const [comment, setComment] = useState('');
  const [useSig, setUseSig] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const [preview, setPreview] = useState(null); // PDF 미리보기할 문서

  const { docs: list, loading: listLoading, error: listError } = useApprovalList(box);
  const pickedId = wanted ?? selId ?? list[0]?.id ?? null;
  const { doc: sel, error: selError } = useApprovalDoc(pickedId);
  const left = state.leave.total - state.leave.used;

  // 카드·홈에서 ?doc= 로 들어오면 그 문서가 있는 결재함으로 (문서를 받은 뒤 한 번만 맞춘다)
  const [opened, setOpened] = useState(null);
  if (wanted && sel?.id === wanted && opened !== wanted) {
    setOpened(wanted);
    setBox(boxOf(sel, user.id));
  }
  const missing = wanted && selError?.status === 404;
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
    setBox(submit ? 'mine' : 'draft');
    select(doc.id);
    const resubmit = doc.history.at(-1)?.action === '재상신';
    toast(submit ? `${doc.title} — ${resubmit ? '재상신' : '상신'}했어요${sentTo ? ` · # ${sentTo.name} 에 카드를 보냈어요` : ''}` : '임시저장했어요');
    return { ok: true };
  };

  // 승인 · 전결 · 반려 (서명은 "이 서명 사용"을 체크했을 때만, 그 순간의 이미지를 서버가 문서에 복사)
  const decide = async (action) => {
    const body = { comment, useSignature: useSig && Boolean(mySig) };
    const fn = action === '승인' ? approveDoc : action === '전결' ? delegateDoc : rejectDoc;
    const d = await run(() => fn(token, sel.id, body));
    if (!d) return;
    resetDecision();
    const what = d.status === '진행' ? `승인했어요, 다음은 ${d.line[d.step]}` : d.status === '반려' ? '반려했어요' : d.final === '전결' ? `전결했어요 (남은 ${d.skipped.length}단계 생략)` : '최종 승인했어요';
    toast(`${d.title} — ${what}`);
  };

  const removeDraft = async (doc) => {
    if ((await run(() => removeDoc(token, doc.id))) === null) return;
    setSelId(null);
    toast('임시 문서를 지웠어요');
  };
  const withdraw = async (doc) => {
    const d = await run(() => withdrawDoc(token, doc.id));
    if (!d) return;
    setBox('draft');
    select(d.id);
    toast(`${d.title} — 회수했어요. 고쳐서 다시 상신할 수 있어요`);
  };

  const onSignature = async (dataUrl) => {
    try {
      await saveSignature(token, dataUrl);
    } catch (err) {
      toast(err.message);
      return;
    }
    if (!dataUrl) setUseSig(false);
    toast(dataUrl ? '서명을 저장했어요' : '서명을 지웠어요. 이미 결재한 문서의 서명은 그대로예요');
  };

  const switchAccount = async (username) => {
    try {
      await login(username, 'test1234');
      clearWanted();
      setSelId(null);
      resetDecision();
      toast(`${username} 계정으로 바꿨어요 (시연)`);
    } catch (err) {
      toast(`계정을 못 바꿨어요: ${err.message}`);
    }
  };

  const pdfSaved = (r) => toast(`${r.name} 저장했어요 (A4 ${r.pages}쪽)`);
  const can = sel?.can ?? {};
  const remain = sel ? sel.line.length - 1 - sel.step : 0;

  return (
    <div className="tt-page">
      <PageHead title="전자결재" proto={false} sub="인사 · 총무 · 회계 · 영업 · 관리 양식. 채팅에서 /휴가 로 신청해도 여기에 보여요.">
        {import.meta.env.DEV && (
          <label className="ap-viewer" title="개발 서버에서만 보여요. 테스트 계정으로 다시 로그인해요">
            시연 계정
            <select value="" onChange={(e) => e.target.value && switchAccount(e.target.value)}>
              <option value="">{user.nickname} (지금)</option>
              {DEMO_ACCOUNTS.filter(([, label]) => !label.startsWith(user.nickname)).map(([u, label]) => (
                <option key={u} value={u}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => setSigOpen(true)}>내 서명{mySig ? '' : ' (없음)'}</button>
        <button type="button" className="primary" onClick={() => setEditing('new')}>＋ 기안 작성</button>
      </PageHead>

      <div className="tt-leave">
        <div>
          <strong>{left}일</strong>
          <span>남은 연차 <span className="tt-proto">시연</span></span>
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

      {missing && (
        <p className="ap-reject-note">
          <strong>{wanted}</strong> 문서를 열 수 없어요. 기안자와 결재선에 든 사람만 볼 수 있어요.
        </p>
      )}

      <div className="tt-tabs">
        {BOXES.map((b) => (
          <button key={b.key} type="button" className={box === b.key ? 'active' : ''} onClick={() => { clearWanted(); setBox(b.key); setSelId(null); resetDecision(); }}>
            {b.label} {b.key !== 'done' && b.key !== 'rejected' && <small>{counts[b.key]}</small>}
          </button>
        ))}
      </div>

      <div className="tt-split">
        <ul className="tt-rows">
          {listError && <li className="form-error tt-empty">{listError}</li>}
          {!listError && list.length === 0 && <li className="muted tt-empty">{listLoading ? '불러오는 중…' : '없어요'}</li>}
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" className={pickedId === d.id ? 'active' : ''} onClick={() => select(d.id)}>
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
                  {typeof h.signature === 'string' && <SignatureImage src={h.signature} alt={`${h.who} 서명 (처리 당시)`} small />}
                </li>
              ))}
            </ol>

            {can.approve && (
              <div className="ap-decide">
                <label>
                  의견 <small>(반려 · 전결할 때는 꼭 적어 주세요)</small>
                  <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={200} />
                </label>
                {mySig ? (
                  <label className="ap-sig-use">
                    <input type="checkbox" checked={useSig} onChange={(e) => setUseSig(e.target.checked)} />
                    <SignatureImage src={mySig} alt={`${user.nickname} 저장된 서명`} small />
                    <span>내 서명을 이 결재(승인 · 전결)에 사용하는 것에 동의해요</span>
                  </label>
                ) : (
                  <p className="muted ap-wait">
                    저장된 서명이 없어요. 서명 없이 결재하거나 <button type="button" className="link-button" onClick={() => setSigOpen(true)}>서명 등록</button> 후 결재하세요.
                  </p>
                )}
                {can.delegate && <p className="ap-form-note">팀장 전결 가능: 전결하면 남은 {remain}단계를 생략하고 바로 완료돼요.</p>}
                {error && <p className="form-error">{error}</p>}
                <div className="tt-actions">
                  <span className="muted">내 결재 차례예요 ({sel.step}차 / {sel.line.length - 1}차)</span>
                  <button type="button" onClick={() => decide('반려')} disabled={busy}>반려</button>
                  {can.delegate && <button type="button" onClick={() => decide('전결')} disabled={busy}>전결</button>}
                  <button type="button" className="primary" onClick={() => decide('승인')} disabled={busy}>
                    {sel.step === sel.line.length - 1 ? '최종 승인' : '승인'}
                  </button>
                </div>
              </div>
            )}
            {sel.status === '진행' && !can.approve && (
              <p className="muted ap-wait">
                지금은 <strong>{sel.line[sel.step]}</strong> 차례예요.
              </p>
            )}
            {can.withdraw && (
              <div className="tt-actions">
                <span className="muted">아직 아무도 처리하지 않았어요</span>
                <button type="button" onClick={() => withdraw(sel)} disabled={busy}>회수</button>
              </div>
            )}
            {can.edit && (
              <div className="tt-actions">
                <span className="muted">{sel.status === '임시' ? '임시저장한 문서예요' : `${sel.status}된 문서예요. 고쳐서 다시 상신할 수 있어요`}</span>
                {can.remove && <button type="button" onClick={() => removeDraft(sel)} disabled={busy}>삭제</button>}
                <button type="button" className="primary" onClick={() => setEditing(sel)}>{sel.status === '임시' ? '편집 · 상신' : '고쳐서 재상신'}</button>
              </div>
            )}
            {!can.approve && error && <p className="form-error">{error}</p>}
          </article>
        )}
      </div>

      {editing && (
        <ApprovalForm doc={editing === 'new' ? null : editing} rooms={rooms} onSave={onSave} onClose={() => setEditing(null)} onSampleSaved={pdfSaved} />
      )}
      {sigOpen && <SignatureDialog key={user.id} name={user.nickname} current={mySig} onSave={onSignature} onClose={() => setSigOpen(false)} />}
      {preview && <PdfPreviewDialog doc={preview} onClose={() => setPreview(null)} onSaved={pdfSaved} />}
    </div>
  );
}

// 결재선 칸의 사람: 이름 · 부서 직책 (기안 · 지정 당시)
function personText(doc, i) {
  const u = doc.lineUsers?.[i];
  return u ? `${u.name} · ${u.dept ?? '부서 없음'} ${u.title ?? ''}`.trim() : doc.line[i];
}

// 결재선: 기안 → 1차 → 2차 … 칸마다 결과 · 시각 · 처리 당시 서명 (전결로 생략된 칸은 따로 표시)
function LineView({ doc }) {
  return (
    <ol className="tt-line">
      {lineResults(doc).map((c) => (
        <li key={c.step} className={c.state}>
          <strong>{c.who}</strong>
          <small>{c.role}</small>
          {typeof c.signature === 'string' && <SignatureImage src={c.signature} alt={`${c.who} 서명`} small />}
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
