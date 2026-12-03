import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { COLORS } from './calendarOptions.js';
import { createEvent, updateEvent, deleteEvent } from './useCalendar.js';

// 내 일정 추가·수정 창. event 가 있으면 수정(삭제 버튼도), 없으면 date 날짜로 새 일정
export default function EventDialog({ event, date, onClose, toast }) {
  const { token } = useAuth();
  const editing = Boolean(event);
  const [v, setV] = useState(() =>
    editing
      ? { title: event.title, date: event.date, endDate: event.endDate, allDay: event.allDay, start: event.start ?? '09:00', end: event.end ?? '10:00', color: event.color, memo: event.memo }
      : { title: '', date, endDate: date, allDay: false, start: '09:00', end: '10:00', color: 'blue', memo: '' },
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (key) => (e) => setV((p) => ({ ...p, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const run = async (fn, done) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      toast(done);
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (!v.title.trim()) return setError('일정 제목을 적어 주세요.');
    if (v.allDay && v.endDate < v.date) return setError('끝나는 날이 시작하는 날보다 앞이에요.');
    if (!v.allDay && v.end <= v.start) return setError('끝나는 시각이 시작보다 늦어야 해요.');
    const body = v.allDay
      ? { title: v.title, date: v.date, endDate: v.endDate, allDay: true, color: v.color, memo: v.memo }
      : { title: v.title, date: v.date, allDay: false, start: v.start, end: v.end, color: v.color, memo: v.memo };
    return run(() => (editing ? updateEvent(token, event.id, body) : createEvent(token, body)), editing ? '일정을 고쳤어요.' : '일정을 추가했어요.');
  };

  return (
    <Dialog title={editing ? '✏️ 일정 수정' : '＋ 일정 추가'} onClose={onClose} wide>
      <form className="dialog-form composer" onSubmit={submit}>
        <label>
          제목
          <input value={v.title} onChange={set('title')} maxLength={100} placeholder="예) 기획 회의" autoFocus />
        </label>

        <label className="composer-check">
          <input type="checkbox" checked={v.allDay} onChange={set('allDay')} /> 종일
        </label>

        {v.allDay ? (
          <div className="composer-row">
            <label>
              시작하는 날
              <input
                type="date"
                value={v.date}
                onChange={(e) => setV((p) => ({ ...p, date: e.target.value, endDate: p.endDate < e.target.value ? e.target.value : p.endDate }))}
              />
            </label>
            <label>
              끝나는 날
              <input type="date" value={v.endDate} min={v.date} onChange={set('endDate')} />
            </label>
          </div>
        ) : (
          <div className="composer-row">
            <label>
              날짜
              <input type="date" value={v.date} onChange={(e) => setV((p) => ({ ...p, date: e.target.value, endDate: e.target.value }))} />
            </label>
            <label>
              시작
              <input type="time" value={v.start} step={300} onChange={set('start')} />
            </label>
            <label>
              끝
              <input type="time" value={v.end} step={300} onChange={set('end')} />
            </label>
          </div>
        )}

        <fieldset className="tt-colors">
          <legend>색</legend>
          {COLORS.map((c) => (
            <label key={c.key} title={c.label} className={v.color === c.key ? 'on' : ''} style={{ '--c': c.hex }}>
              <input type="radio" name="color" value={c.key} checked={v.color === c.key} onChange={set('color')} aria-label={c.label} />
            </label>
          ))}
        </fieldset>

        <label>
          메모 <small>(선택)</small>
          <textarea value={v.memo} onChange={set('memo')} rows={2} maxLength={500} />
        </label>

        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          {editing &&
            (confirmDelete ? (
              <button type="button" className="danger-fill tt-left" disabled={busy} onClick={() => run(() => deleteEvent(token, event.id), '일정을 지웠어요.')}>
                정말 삭제
              </button>
            ) : (
              <button type="button" className="tt-left" onClick={() => setConfirmDelete(true)}>
                삭제
              </button>
            ))}
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="primary" disabled={busy}>
            저장
          </button>
        </div>
      </form>
    </Dialog>
  );
}
