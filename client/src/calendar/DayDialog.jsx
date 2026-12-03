import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { STICKERS } from './calendarOptions.js';
import { putSticker, removeSticker } from './useCalendar.js';

// 날짜 칸을 누르면 뜨는 그날 창: 스티커 고르기 + 그날 일정 목록 + 일정 추가
// items: [{ id, time, title, color, label, mine, event, link }]
export default function DayDialog({ date, title, sticker, items, onAdd, onEdit, onClose, toast }) {
  const { token } = useAuth();
  const [busy, setBusy] = useState(false);

  const choose = async (s) => {
    setBusy(true);
    try {
      if (s === sticker) await removeSticker(token, date);
      else await putSticker(token, date, s);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dialog-form tt-day">
        <section>
          <h3>스티커 {sticker && <small className="muted">· 같은 걸 한 번 더 누르면 떼요</small>}</h3>
          <div className="tt-stickers" role="group" aria-label="스티커">
            {STICKERS.map(({ s, label }) => (
              <button key={s} type="button" className={s === sticker ? 'on' : ''} disabled={busy} onClick={() => choose(s)} title={label} aria-pressed={s === sticker}>
                {s}
              </button>
            ))}
          </div>
        </section>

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
                  {e.mine ? (
                    <button type="button" className="tt-day-ev" onClick={() => onEdit(e.event)}>
                      {e.title} <small className="muted">✏️</small>
                    </button>
                  ) : e.link ? (
                    <a href={e.link} target="_blank" rel="noreferrer">
                      {e.title}
                    </a>
                  ) : (
                    <span>{e.title}</span>
                  )}
                  <small className="muted tt-day-kind">{e.label}</small>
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
