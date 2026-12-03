import Dialog from '../components/common/Dialog.jsx';
import Icon from './Icon.jsx';

// 날짜 칸을 누르면 뜨는 그날 창: 그날 일정 목록 + 일정 추가
// items: [{ id, time, title, color, label, mine, event, link }]
export default function DayDialog({ title, items, onAdd, onEdit, onClose }) {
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
                  {e.mine ? (
                    <button type="button" className="tt-day-ev" onClick={() => onEdit(e.event)}>
                      {e.title} <span className="muted tt-day-edit"><Icon name="pencil" size={13} /></span>
                    </button>
                  ) : e.link ? (
                    <a href={e.link} target="_blank" rel="noreferrer">
                      {e.title}
                    </a>
                  ) : (
                    <span>{e.title}</span>
                  )}
                  <small className="muted tt-day-kind" title={e.labelFull ?? e.label}>
                    {e.label}
                  </small>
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
