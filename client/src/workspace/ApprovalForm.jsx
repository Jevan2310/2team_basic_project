import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopover } from '../components/common/usePopover.js';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { FORM_CATEGORIES, FORMS, VACATION_TYPES, PAY_METHODS, formsOf, emptyForm, checkForm, autoTitle, purchaseTotal, vacationDays, won, sampleDoc } from './approval.js';
import { usePeople, myLeader, personText } from './approvalApi.js';
import { PdfPreview } from './PdfPreview.jsx';
import DatePicker from '../components/common/DatePicker.jsx';
import './approval.css';
import { useDemo } from './demoData.js';

// 내 연차 확인: 휴가 신청서의 '휴가 종류' 줄 오른쪽 작은 버튼 → 누르면 말풍선 (남은 연차 · 사용 · 이번 신청 뒤)
// 연차 수는 아직 시연 값 (개발 서버에서만 '시연 값' 표시)
function LeaveCheck({ days }) {
  const { state } = useDemo();
  const { total, used } = state.leave;
  const left = total - used;
  const p = usePopover({ width: 248, height: 200 });
  const btnRect = p.open ? p.btn.current?.getBoundingClientRect() : null;
  const style = p.style && btnRect ? { ...p.style, maxHeight: undefined, left: Math.max(8, btnRect.right - 248) } : p.style; // 버튼 오른쪽 끝에 맞춤
  const after = left - days;
  return (
    <>
      <button ref={p.btn} type="button" className={`ap-leave-btn ${p.open ? 'open' : ''}`} onClick={p.toggle} aria-haspopup="dialog" aria-expanded={p.open}>
        내 연차
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {p.open &&
        p.pos &&
        createPortal(
          <div ref={p.pop} className="ap-leave-pop" role="dialog" aria-label="내 연차" style={style}>
            <span className="ap-leave-k">남은 연차</span>
            <strong className="ap-leave-n">
              {left}일<small> / {total}일</small>
            </strong>
            <span className="ap-leave-bar" aria-hidden="true">
              <i style={{ width: `${Math.max(0, Math.min(100, (left / total) * 100))}%` }} />
            </span>
            <span className="ap-leave-sub">올해 {used}일 사용</span>
            {days > 0 && (
              <span className={`ap-leave-after ${after < 0 ? 'over' : ''}`}>
                이번 신청 {days}일 → 신청 뒤 <b>{after}일</b>
              </span>
            )}
            {import.meta.env.DEV && <small className="ap-leave-demo">시연 값</small>}
          </div>,
          document.body,
        )}
    </>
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

  const setDate = (key) => (d) => setValues((prev) => ({ ...prev, [key]: d }));
  return (
    <Dialog title={doc ? (doc.status === '임시' ? '임시 문서 편집' : `${doc.status}된 문서 고치기`) : '기안 작성'} onClose={onClose} wide className="ap-dialog">
      <form
        className="ap-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(true);
        }}
      >
        <div className="ap-frow form">
          <Field label="카테고리">
            <select value={def.category} onChange={(e) => changeForm(formsOf(e.target.value)[0])} disabled={Boolean(doc)}>
              {FORM_CATEGORIES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="양식">
            <select value={form} onChange={(e) => changeForm(e.target.value)} disabled={Boolean(doc)}>
              {formsOf(def.category).map((k) => (
                <option key={k} value={k}>
                  {FORMS[k].label}
                </option>
              ))}
            </select>
          </Field>
          <button type="button" className="ap-btn ghost small ap-sample-link" onClick={() => setShowSample(true)}>
            출력 모양 보기
          </button>
        </div>
        <Field label="제목" hint="비우면 자동">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder={autoTitle(form, values)} />
        </Field>
        {def.note && <p className="ap-form-note">{def.note}</p>}

        {def.fields?.map(({ key, label, type, maxLength, multiline, optional, min }) => (
          <Field key={key} label={`${label}${type === 'number' ? ' (원)' : type === 'percent' ? ' (%)' : ''}`} req={!optional} hint={optional ? '선택' : ''}>
            {multiline ? (
              <textarea value={values[key] ?? ''} onChange={set(key)} maxLength={maxLength} rows={2} />
            ) : type === 'date' ? (
              <DatePicker value={values[key] ?? ''} onChange={setDate(key)} allowEmpty={Boolean(optional)} ariaLabel={label} />
            ) : (
              <input
                type={type === 'percent' ? 'number' : (type ?? 'text')}
                value={values[key] ?? ''}
                onChange={set(key)}
                maxLength={maxLength}
                min={type === 'number' ? (min ?? 1) : type === 'percent' ? 0.1 : undefined}
                max={type === 'percent' ? 100 : undefined}
                step={type === 'percent' ? 0.1 : type === 'number' ? 1 : undefined}
              />
            )}
          </Field>
        ))}

        {form === 'vacation' && (
          <>
            <div className="ap-field">
              <span className="ap-field-l">
                휴가 종류
                <span className="ap-field-r">
                  <LeaveCheck days={values.from && values.to && values.to >= values.from ? vacationDays(values) : 0} />
                </span>
              </span>
              <select aria-label="휴가 종류" value={values.type} onChange={(e) => setValues((prev) => ({ ...prev, type: e.target.value, to: e.target.value.includes('반차') && prev.from ? prev.from : prev.to }))}>
                {VACATION_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="ap-frow">
              <Field label="시작" req>
                <DatePicker value={values.from} onChange={(d) => setValues((prev) => ({ ...prev, from: d, to: !prev.to || prev.to < d || String(prev.type).includes('반차') ? d : prev.to }))} ariaLabel="휴가 시작" />
              </Field>
              <Field label="끝" req hint={values.from && values.to && values.to >= values.from ? `${vacationDays(values)}일 사용` : ''}>
                <DatePicker value={values.to} onChange={setDate('to')} min={values.from} ariaLabel="휴가 끝" disabled={String(values.type).includes('반차')} />
              </Field>
            </div>
            <Field label="사유" hint="선택">
              <input value={values.reason} onChange={set('reason')} maxLength={60} placeholder="개인 사유" />
            </Field>
            <Field label="업무 대행" hint="선택">
              <input value={values.proxy} onChange={set('proxy')} maxLength={20} />
            </Field>
          </>
        )}

        {form === 'purchase' && (
          <>
            <Field label="품목" req>
              <input value={values.item} onChange={set('item')} maxLength={40} placeholder="예) 27인치 모니터" />
            </Field>
            <div className="ap-frow three">
              <Field label="수량" req>
                <input type="number" min="1" step="1" value={values.qty} onChange={set('qty')} />
              </Field>
              <Field label="단가 (원)" req>
                <input type="number" min="0" step="100" value={values.unitPrice} onChange={set('unitPrice')} />
              </Field>
              <Field label="총액">
                <output className="ap-total">{won(purchaseTotal(values))}</output>
              </Field>
            </div>
            <Field label="구매 사유" req>
              <input value={values.reason} onChange={set('reason')} maxLength={80} />
            </Field>
            <Field label="구매처" hint="선택">
              <input value={values.vendor} onChange={set('vendor')} maxLength={30} />
            </Field>
          </>
        )}

        {form === 'expense' && (
          <>
            <Field label="지출 내용" req>
              <input value={values.purpose} onChange={set('purpose')} maxLength={40} placeholder="예) 팀 회식" />
            </Field>
            <div className="ap-frow three">
              <Field label="금액 (원)" req>
                <input type="number" min="0" step="100" value={values.amount} onChange={set('amount')} />
              </Field>
              <Field label="사용일" req>
                <DatePicker value={values.spentOn} onChange={setDate('spentOn')} ariaLabel="사용일" />
              </Field>
              <Field label="결제 수단">
                <select value={values.method} onChange={set('method')}>
                  {PAY_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="상세" hint="선택">
              <textarea value={values.detail} onChange={set('detail')} rows={2} maxLength={150} />
            </Field>
          </>
        )}

        <div className="ap-field">
          <span className="ap-field-l">
            결재선 <Req />
            <small>위에서부터 차례로 결재해요</small>
          </span>
          <ol className="ap-linelist">
            <li className="me">
              <span className="ap-step">기안</span>
              <span className="ap-line-who">{personText(user)}</span>
            </li>
            {line.map((id, i) => (
              <li key={id}>
                <span className="ap-step">{i + 1}차</span>
                <span className="ap-line-who">
                  {labelOf(id)}
                  {!picked && leader?.id === id && <small> · 내 팀장 (자동)</small>}
                </span>
                <span className="ap-line-btns">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${nameOf(id)} 앞으로`}>
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === line.length - 1} aria-label={`${nameOf(id)} 뒤로`}>
                    ↓
                  </button>
                  <button type="button" onClick={() => setLine((prev) => prev.filter((n) => n !== id))} aria-label={`${nameOf(id)} 빼기`}>
                    ×
                  </button>
                </span>
              </li>
            ))}
            {line.length === 0 && <li className="empty">결재자를 골라 주세요{leader ? '' : ' (내 팀장이 없어 자동으로 채우지 못했어요)'}</li>}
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
              <button type="button" className="ap-btn small" onClick={add} disabled={!pick}>
                추가
              </button>
            </div>
          )}
        </div>

        {rooms && (
          <Field label="상신하면서 채팅방에 결재 요청 카드 보내기" hint="선택">
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">보내지 않음</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  # {r.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="ap-footer">
          <button type="button" className="ap-btn ghost" onClick={onClose}>
            취소
          </button>
          <button type="button" className="ap-btn" onClick={() => save(false)} disabled={busy}>
            임시저장
          </button>
          <button type="submit" className="ap-btn primary" disabled={busy}>
            상신
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// 항목 한 줄: 이름 · 필수(*) · 보조 글이 한 줄에, 아래에 입력칸
function Field({ label, req = false, hint = '', children }) {
  return (
    <label className="ap-field">
      <span className="ap-field-l">
        {label}
        {req && <Req />}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

const Req = () => (
  <small className="ap-req" aria-label="필수">
    *
  </small>
);
