// 왼쪽 메뉴 묶음 제목 (피그마 시안의 "Today · 12 Total"): 제목 · 개수, 누르면 접고 펼침. children = 오른쪽 ＋ 같은 버튼
// 사이드바에는 아이콘을 쓰지 않는다 (2026-12-04 점검 결과)
export default function GroupHead({ title, count, open, onToggle, children }) {
  return (
    <h3 className="tt-group-head">
      <button type="button" className="tt-group-toggle" onClick={onToggle} aria-expanded={open}>
        <span className="tt-group-title">{title}</span>
        {count != null && <span className="tt-group-count">{count}</span>}
      </button>
      {children}
    </h3>
  );
}
