import Icon from '../components/common/Icon.jsx';

// 왼쪽 메뉴 묶음 제목 (피그마 시안의 "Today · 12 Total"): ▾ · 제목 · 개수, 누르면 접고 펼침. children = 오른쪽 ＋ 같은 버튼
export default function GroupHead({ title, count, open, onToggle, children }) {
  return (
    <h3 className="tt-group-head">
      <button type="button" className="tt-group-toggle" onClick={onToggle} aria-expanded={open}>
        <span className={`tt-group-caret ${open ? '' : 'closed'}`} aria-hidden="true">
          <Icon name="chevron-down" size={14} />
        </span>
        <span className="tt-group-title">{title}</span>
        {count != null && <span className="tt-group-count">{count}</span>}
      </button>
      {children}
    </h3>
  );
}

// 묶음 내용: 접고 펼칠 때 높이가 부드럽게 바뀐다 (0fr ↔ 1fr). 접힌 동안은 inert 로 Tab 이동에서도 빠짐
export function Collapse({ open, children }) {
  return (
    <div className={`tt-collapse ${open ? 'open' : ''}`} inert={!open}>
      <div className="tt-collapse-inner">{children}</div>
    </div>
  );
}
