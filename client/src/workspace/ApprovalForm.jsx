import { useMemo, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { FORM_CATEGORIES, FORMS, PEOPLE, DEFAULT_LINE, VACATION_TYPES, PAY_METHODS, formsOf, emptyForm, checkForm, autoTitle, purchaseTotal, vacationDays, won, personLabel, sampleDoc } from './approval.js';
import { PdfPreview } from './PdfPreview.jsx';

// 기안 작성 · 임시 문서 편집 창 (시연)
// doc: 편집할 임시 문서 (없으면 새 기안), viewer: 기안하는 사람, rooms: 상신하면서 카드를 보낼 수 있는 채널
// onSave({ id, form, title, values, line }, submit, roomId) → { ok, message }
// "양식 출력 예시"는 고른 양식에 샘플 값을 넣어 PDF 모양만 보여 준다 (문서는 만들어지지 않음)
export default function ApprovalForm({ doc, viewer, rooms, onSave, onClose, onSampleSaved }) {
  const [form, setForm] = useState(doc?.form ?? 'vacation');
  const [title, setTitle] = useState(doc?.title ?? '');
  const [values, setValues] = useState(() => doc?.values ?? emptyForm('vacation'));
  const [line, setLine] = useState(() => doc?.line.slice(1) ?? DEFAULT_LINE.filter((n) => n !== viewer));
  const [pick, setPick] = useState('');
  const [roomId, setRoomId] = useState(''); // 기본은 "보내지 않음" (결재 내용이 채널에 실수로 올라가지 않게)
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSample, setShowSample] = useState(false);
  const def = FORMS[form];
  const sample = useMemo(() => (showSample ? sampleDoc(form, viewer, line) : null), [showSample, form, viewer, line]);

  const set = (key) => (e) => setValues((prev) => ({ ...prev, [key]: e.target.value }));
  const changeForm = (next) => {
    setForm(next);
    setValues(emptyForm(next));
    setError('');
  };

  // 결재선: 고르기 · 순서 바꾸기 · 빼기 (기안자는 맨 앞에 자동)
  const candidates = PEOPLE.filter((p) => p.name !== viewer && !line.includes(p.name));
  const move = (i, d) =>
    setLine((prev) => {
      const next = [...prev];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  const add = () => {
    if (!pick) return;
    setLine((prev) => [...prev, pick]);
    setPick('');
  };

  const save = async (submit) => {
    if (submit) {
      const problem = checkForm(form, values, [viewer, ...line]);
      if (problem) return setError(problem);
    }
    setBusy(true);
    const result = await onSave({ id: doc?.id, form, title, values, line }, submit, submit ? Number(roomId) || null : null);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    onClose();
  };

  if (showSample) {
    return (
      <Dialog title={`🧾 양식 출력 예시 — ${def.label} (샘플)`} onClose={onClose} wide>
        <p className="ap-sample-note">
          <strong>샘플</strong> 예시 값으로 출력 모양만 보여 줘요. 실제 문서는 만들어지지 않아요.
        </p>
        <PdfPreview doc={sample} onSaved={onSampleSaved} extra={<button type="button" onClick={() => setShowSample(false)}>← 양식으로 돌아가기</button>} />
      </Dialog>
    );
  }

  return (
    <Dialog title={doc ? '✍️ 임시 문서 편집' : '✍️ 기안 작성'} onClose={onClose} wide>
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
                  {FORMS[k].icon} {FORMS[k].label}
                </option>
              ))}
            </select>
          </label>
          <div className="ap-sample-btn">
            <button type="button" onClick={() => setShowSample(true)}>🧾 양식 출력 예시</button>
          </div>
        </div>
        <label>
          제목 <small>(비우면 자동)</small>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} placeholder={autoTitle(form, values)} />
        </label>
        {def.note && <p className="ap-form-note">ℹ️ {def.note}</p>}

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
              <span className="ap-step">기안</span> {personLabel(viewer)}
            </li>
            {line.map((name, i) => (
              <li key={name}>
                <span className="ap-step">{i + 1}차</span> {personLabel(name)}
                <span className="ap-line-btns">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${name} 앞으로`}>↑</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === line.length - 1} aria-label={`${name} 뒤로`}>↓</button>
                  <button type="button" onClick={() => setLine((prev) => prev.filter((n) => n !== name))} aria-label={`${name} 빼기`}>✕</button>
                </span>
              </li>
            ))}
          </ol>
          {candidates.length > 0 && (
            <div className="ap-line-add">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="결재자 고르기">
                <option value="">결재자 추가…</option>
                {candidates.map((p) => (
                  <option key={p.name} value={p.name}>
                    {personLabel(p.name)}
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
