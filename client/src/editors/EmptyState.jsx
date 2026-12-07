// 편집 칸 가운데의 안내 화면 (파일이 사라짐 · 미리보기 없음 · 구글 문서를 못 엶 …) — 빈 편집 칸과 같은 결
//   icon: 흐린 동그라미 안에 넣을 아이콘, tone: 'muted' | 'warn' (아이콘 오른쪽 아래 작은 표시)
//   title: 굵은 한 줄, desc: 회색 설명, children: 버튼들
export default function EmptyState({ icon, title, desc, tone = 'muted', children }) {
  return (
    <div className="empty-state">
      <div className={`empty-state-icon ${tone}`} aria-hidden="true">
        {icon}
      </div>
      <strong className="empty-state-title">{title}</strong>
      {desc && <p className="empty-state-desc">{desc}</p>}
      {children && <div className="empty-state-actions">{children}</div>}
    </div>
  );
}
