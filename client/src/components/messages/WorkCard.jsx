// 업무 카드 (초안): 휴가 신청·회의실 예약·주간보고·공지·결재를 채팅에 남긴 카드.
// 내용은 메시지 metadata 에 { kind, title, fields: [[이름, 값]], note } 로 들어 있다.
const CARD_STYLE = {
  vacation: { icon: '🌴', label: '휴가 신청', tone: 'green' },
  meeting: { icon: '🏢', label: '회의실 예약', tone: 'blue' },
  report: { icon: '📝', label: '주간보고', tone: 'violet' },
  notice: { icon: '📢', label: '공지', tone: 'amber' },
  approval: { icon: '✍️', label: '결재 요청', tone: 'rose' },
  request: { icon: '📨', label: '요청 공문', tone: 'slate' },
};

export default function WorkCard({ card }) {
  const style = CARD_STYLE[card?.kind];
  if (!style) return <span className="file-card muted">알 수 없는 카드</span>;
  const fields = Array.isArray(card.fields) ? card.fields : [];
  return (
    <span className={`work-card tone-${style.tone}`}>
      <span className="work-card-head">
        <span aria-hidden="true">{style.icon}</span>
        <span className="work-card-kind">{style.label}</span>
      </span>
      <strong className="work-card-title">{card.title}</strong>
      {fields.length > 0 && (
        <span className="work-card-fields">
          {fields.map(([k, v]) => (
            <span key={k} className="work-card-row">
              <span className="work-card-k">{k}</span>
              <span className="work-card-v">{v}</span>
            </span>
          ))}
        </span>
      )}
      {card.note && <span className="work-card-note">{card.note}</span>}
    </span>
  );
}
