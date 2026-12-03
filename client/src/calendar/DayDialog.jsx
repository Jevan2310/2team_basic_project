import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import Icon from './Icon.jsx';
import { deleteEvent } from './useCalendar.js';

// 날짜 칸을 누르면 뜨는 그날 창: 그날 일정 목록 + 일정 추가
// 내 일정은 줄마다 [수정] [삭제], 남이 공유한 일정은 눌러서 보기
// items: [{ id, time, title, color, label, kind, mine, event, link }]
export default function DayDialog({ title, items, onAdd, onEdit, onView, onClose, toast }) {
  const { token } = useAuth();
  const [confirmId, setConfirmId] = useState(null); // 삭제 확인 중인 일정 id
  const [busy, setBusy] = useState(false);

  const remove = async (event) => {
    setBusy(true);
    try {
      await deleteEvent(token, event.id);
      toast('일정을 지웠어요.');
      setConfirmId(null);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={title} onClose={onClose} wide>
      <div className="dialog-form tt-day">
        <section>
          <h3>일정 {items.length > 0 && <small className="muted">{items.length}개</small>}</h3>
          {items.length === 0 ? (
            <p className="muted tt-empty">이 날 일정이 없어요</p>
          ) : (
            <ul className="tt-day-list">
              {items.map((e) => (
                <li key={e.id}>
                  <span className="tt-dot" style={{ background: e.color }} />
                  <span className="tt-time">{e.time}</span>
                  <span className="tt-day-main">
                    {e.mine ? (
                      <button type="button" className="tt-day-ev" onClick={() => onEdit(e.event)}>
                        {e.title}
                      </button>
                    ) : e.kind === 'shared' ? (
                      <button type="button" className="tt-day-ev" onClick={() => onView(e.event)}>
                        {e.title}
                      </button>
                    ) : e.link ? (
                      <a href={e.link} target="_blank" rel="noreferrer">
                        {e.title}
                      </a>
                    ) : (
                      <span>{e.title}</span>
                    )}
                    <small className="muted">{e.label}</small>
                  </span>
                  {e.mine &&
                    (confirmId === e.event.id ? (
                      <span className="tt-day-actions">
                        <span className="tt-day-ask">삭제할까요?</span>
                        <button type="button" className="tt-act danger" disabled={busy} onClick={() => remove(e.event)}>
                          삭제
                        </button>
                        <button type="button" className="tt-act" onClick={() => setConfirmId(null)}>
                          취소
                        </button>
                      </span>
                    ) : (
                      <span className="tt-day-actions">
                        <button type="button" className="tt-act" onClick={() => onEdit(e.event)} aria-label={`${e.title} 수정`}>
                          <Icon name="pencil" size={14} /> 수정
                        </button>
                        <button type="button" className="tt-act" onClick={() => setConfirmId(e.event.id)} aria-label={`${e.title} 삭제`}>
                          <Icon name="trash" size={14} /> 삭제
                        </button>
                      </span>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            닫기
          </button>
          <button type="button" className="primary" onClick={onAdd}>
            ＋ 이 날 일정 추가
          </button>
        </div>
      </div>
    </Dialog>
  );
}
