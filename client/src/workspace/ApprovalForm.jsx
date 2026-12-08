import { useMemo, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { FORM_CATEGORIES, FORMS, VACATION_TYPES, PAY_METHODS, formsOf, emptyForm, checkForm, autoTitle, purchaseTotal, vacationDays, won, sampleDoc } from './approval.js';
import { usePeople, myLeader, personText } from './approvalApi.js';
import { PdfPreview } from './PdfPreview.jsx';
import { useDemo } from './demoData.js';

// 연차 띠: 휴가 신청 문서를 보거나 휴가 신청서를 쓸 때만 보여 준다 (연차 수는 아직 시연 값)
export function LeaveBand() {
  const { state } = useDemo();
  const { total, used } = state.leave;
  return (
    <div className="tt-leave ap-leave">
      <div>
        <strong>{total - used}일</strong>
        <span>
          남은 연차 {import.meta.env.DEV && <span className="tt-proto">시연</span>}
        </span>
      </div>
      <div>
        <strong>{used}일</strong>
        <span>사용</span>
      </div>
      <div>
        <strong>{total}일</strong>
        <span>올해 연차</span>
      </div>
      <div className="tt-leave-bar">
        <span style={{ width: `${Math.min(100, (used / total) * 100)}%` }} />
      </div>
    </div>
  );
}

// 기안 작성 · 임시 / 반려 / 회수 문서 편집 창
// doc: 고칠 문서 (없으면 새 기안), rooms: 상신하면서 카드를 보낼 수 있는 채널
// onSave({ id, form, title, values, line: [사람 id] }, submit, roomId) → { ok, message }
// 결재선: 새 기안은 내 팀장을 1차로 자동 채움 → 회원 목록에서 더하거나 바꿀 수 있다 (점검표 d5)
// "양식 출력 예시"는 고른 양식에 샘플 값을 넣어 PDF 모양만 보여 준다 (문서는 만들어지지 않음)
export default function ApprovalForm({ doc, rooms, onSave, onClose, onSampleSaved }) {
  const { user } = useAuth();
  const people = usePeople();
  const [form, setForm] = useState(doc?.form ?? 'vacation');
  const [title, setTitle] = useState(doc?.title ?? '');
  const [values, setValues] = useState(() => doc?.values ?? emptyForm('vacation'));
  const [picked, setPicked] = useState(() => (doc ? doc.lineUsers.slice(1).map((u) => u.id) : null)); // null = 아직 안 고침 (자동 채움)
  const leader = myLeader(people, user);
  const line = useMemo(() => picked ?? (leader ? [leader.id] : []), [picked, leader]);
  const setLine = (fn) => setPicked(fn(line));
  const [pick, setPick] = useState('');
  const [roomId, setRoomId] = useState(''); // 기본은 "보내지 않음" (결재 내용이 채널에 실수로 올라가지 않게)
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSample, setShowSample] = useState(false);
  const def = FORMS[form];
  const nameOf = (id) => people.find((p) => p.id === id)?.nickname ?? doc?.lineUsers.find((u) => u.id === id)?.name ?? '알 수 없는 사람';
  const labelOf = (id) => {
    const p = people.find((x) => x.id === id);
    if (p) return personText(p);
    const u = doc?.lineUsers.find((x) => x.id === id);
    return u ? `${u.name} · ${u.dept ?? '부서 없음'} ${u.title ?? ''}` : '알 수 없는 사람';
  };
  const sample = useMemo(
    () => (showSample ? sampleDoc(form, user.nickname, [user.nickname, ...line.map((id) => people.find((p) => p.id === id)?.nickname ?? '결재자')]) : null),
    [showSample, form, user.nickname, line, people],
  );

  const set = (key) => (e) => setValues((prev) => ({ ...prev, [key]: e.target.value }));
  const changeForm = (next) => {
    setForm(next);
    setValues(emptyForm(next));
    setError('');
  };

  // 결재선: 고르기 · 순서 바꾸기 · 빼기 (기안자는 맨 앞에 자동). 후보 = 실제 가입한 회원 (나 빼고)
  const candidates = people.filter((p) => p.id !== user.id && !line.includes(p.id));
  const move = (i, d) =>
    setLine((prev) => {
      const next = [...prev];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  const add = () => {
    if (!pick) return;
    setLine((prev) => [...prev, Number(pick)]);
    setPick('');
  };

  const save = async (submit) => {
    if (submit) {
      const problem = checkForm(form, values, [user.id, ...line]);
      if (problem) return setError(problem);
    }
    setBusy(true);
    const result = await onSave({ id: doc?.id, form, title: String(title).trim() || autoTitle(form, values), values, line }, submit, submit ? Number(roomId) || null : null);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    onClose();
  };

  if (showSample) {
    return (
      <Dialog title={`양식 출력 예시 — ${def.label} (샘플)`} onClose={onClose} wide>
        <p className="ap-sample-note">
          <strong>샘플</strong> 예시 값으로 출력 모양만 보여 줘요. 실제 문서는 만들어지지 않아요.
        </p>
        <PdfPreview doc={sample} onSaved={onSampleSaved} extra={<button type="button" onClick={() => setShowSample(false)}>← 양식으로 돌아가기</button>} />
      </Dialog>
    );
  }

  return (
    <Dialog title={doc ? (doc.status === '임시' ? '임시 문서 편집' : `${doc.status}된 문서 고치기`) : '기안 작성'} onClose={onClose} wide>
      <form className="dialog-form composer" onSubmit={(e) => { e.preventDefault(); save(true); }}>
        <div className="composer-row">
          <label>
            카테고리
            <select value={def.category} onChange={(e) => changeForm(formsOf(e.target.value)[0])} disabled={Boolean(doc)}>
              {FORM_CATEGORIES.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>
            양식
            <select value={form} onChange={(e) => changeForm(e.target.value)} disabled={Boolean(doc)}>
              {formsOf(def.category).map((k) => (
                <option key={k} value={k}>
                  {FORMS[k].label}
                </option>
              ))}
            </select>
          </label>
          <div className="ap-sample-btn">
            <button type="button" onClick={() => setShowSample(true)}>양식 출력 예시</button>
          </div>
        </div>
        <label>
          제목 <small>(비우면 자동)</small>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} placeholder={autoTitle(form, values)} />
        </label>
        {def.note && <p className="ap-form-note">{def.note}</p>}

        {def.fields?.map(({ key, label, type, maxLength, multiline, optional, min }) => (
          <label key={key}>
            {label}
            {type === 'number' && ' (원)'}
            {type === 'percent' && ' (%)'} {optional ? <small>(선택)</small> : <Req />}
            {multiline ? (
              <textarea value={values[key] ?? ''} onChange={set(key)} maxLength={maxLength} rows={2} />
            ) : (
              <input
                type={type === 'percent' ? 'number' : type ?? 'text'}
                value={values[key] ?? ''}
                onChange={set(key)}
                maxLength={maxLength}
                min={type === 'number' ? (min ?? 1) : type === 'percent' ? 0.1 : undefined}
                max={type === 'percent' ? 100 : undefined}
                step={type === 'percent' ? 0.1 : type === 'number' ? 1 : undefined}
              />
            )}
          </label>
        ))}

        {form === 'vacation' && (
          <>
            <LeaveBand />
            <label>
              휴가 종류
              <select value={values.type} onChange={set('type')}>
                {VACATION_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <div className="composer-row">
              <label>
                시작 <Req />
                <input type="date" value={values.from} onChange={set('from')} />
              </label>
              <label>
                끝 <Req />
                <input type="date" value={values.to} onChange={set('to')} />
              </label>
            </div>
            {values.from && values.to && values.to >= values.from && <p className="muted composer-hint">{vacationDays(values)}일 사용</p>}
            <label>
              사유 <small>(선택)</small>
              <input value={values.reason} onChange={set('reason')} maxLength={60} placeholder="개인 사유" />
            </label>
            <label>
              업무 대행 <small>(선택)</small>
              <input value={values.proxy} onChange={set('proxy')} maxLength={20} />
            </label>
          </>
        )}

        {form === 'purchase' && (
          <>
            <label>
              품목 <Req />
              <input value={values.item} onChange={set('item')} maxLength={40} placeholder="예) 27인치 모니터" />
            </label>
            <div className="composer-row">
              <label>
                수량 <Req />
                <input type="number" min="1" step="1" value={values.qty} onChange={set('qty')} />
              </label>
              <label>
                단가 (원) <Req />
                <input type="number" min="0" step="100" value={values.unitPrice} onChange={set('unitPrice')} />
              </label>
              <label>
                총액
                <output className="ap-total">{won(purchaseTotal(values))}</output>
              </label>
            </div>
            <label>
              구매 사유 <Req />
              <input value={values.reason} onChange={set('reason')} maxLength={80} />
            </label>
            <label>
              구매처 <small>(선택)</small>
              <input value={values.vendor} onChange={set('vendor')} maxLength={30} />
            </label>
          </>
        )}

        {form === 'expense' && (
          <>
            <label>
              지출 내용 <Req />
              <input value={values.purpose} onChange={set('purpose')} maxLength={40} placeholder="예) 팀 회식" />
            </label>
            <div className="composer-row">
              <label>
                금액 (원) <Req />
                <input type="number" min="0" step="100" value={values.amount} onChange={set('amount')} />
              </label>
              <label>
                사용일 <Req />
                <input type="date" value={values.spentOn} onChange={set('spentOn')} />
              </label>
              <label>
                결제 수단
                <select value={values.method} onChange={set('method')}>
                  {PAY_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              상세 <small>(선택)</small>
              <textarea value={values.detail} onChange={set('detail')} rows={2} maxLength={150} />
            </label>
          </>
        )}

        <fieldset className="ap-line-edit">
          <legend>
            결재선 <Req />
          </legend>
          <ol>
            <li className="muted">
              <span className="ap-step">기안</span> {personText(user)}
            </li>
            {line.map((id, i) => (
              <li key={id}>
                <span className="ap-step">{i + 1}차</span> {labelOf(id)}
                {!picked && leader?.id === id && <small className="muted"> 내 팀장 (자동)</small>}
                <span className="ap-line-btns">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${nameOf(id)} 앞으로`}>↑</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === line.length - 1} aria-label={`${nameOf(id)} 뒤로`}>↓</button>
                  <button type="button" onClick={() => setLine((prev) => prev.filter((n) => n !== id))} aria-label={`${nameOf(id)} 빼기`}>×</button>
                </span>
              </li>
            ))}
            {line.length === 0 && <li className="muted">결재자를 골라 주세요{leader ? '' : ' (내 팀장이 없어 자동으로 채우지 못했어요)'}</li>}
          </ol>
          {candidates.length > 0 && (
            <div className="ap-line-add">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="결재자 고르기">
                <option value="">결재자 추가…</option>
                {candidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {personText(p)}
                  </option>
                ))}
              </select>
              <button type="button" onClick={add} disabled={!pick}>추가</button>
            </div>
          )}
        </fieldset>

        {rooms && (
          <label>
            상신하면서 채팅방에 결재 요청 카드 보내기
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">보내지 않음</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  # {r.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="button" onClick={() => save(false)} disabled={busy}>임시저장</button>
          <button type="submit" className="primary" disabled={busy}>상신</button>
        </div>
      </form>
    </Dialog>
  );
}

const Req = () => (
  <small className="ap-req" aria-label="필수">
    *
  </small>
);
