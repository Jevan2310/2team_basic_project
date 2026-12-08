import { Link } from 'react-router-dom';
import { useDemo } from '../../workspace/demoData.js';
import { docIdOf, statusLabel } from '../../workspace/approval.js';

// 공지 카드: fields 의 "공지번호"로 공지 화면에 (못 보는 공지면 공지 화면이 "볼 수 없는 공지"로 안내)
const NOTICE_FIELD = '공지번호';

// 업무 카드 (초안): 휴가 신청·회의실 예약·주간보고·공지·결재를 채팅에 남긴 카드.
// 내용은 메시지 metadata 에 { kind, title, fields: [[이름, 값]], note } 로 들어 있다.
// 결재 카드·휴가 카드는 fields 의 "문서번호"로 결재 화면에 가고, 상태는 시연 데이터에서 지금 값을 찾아 보여 준다
// (시연 데이터는 이 브라우저에만 있어서, 없으면 보낼 때의 상태 그대로).
const CARD_STYLE = {
  vacation: { icon: '', label: '휴가 신청', tone: 'green' },
  meeting: { icon: '', label: '회의실 예약', tone: 'blue' },
  report: { icon: '', label: '주간보고', tone: 'violet' },
  notice: { icon: '', label: '공지', tone: 'amber' },
  approval: { icon: '', label: '결재 요청', tone: 'rose' },
  request: { icon: '', label: '요청 공문', tone: 'slate' },
};

export default function WorkCard({ card }) {
  const demo = useDemo();
  const style = CARD_STYLE[card?.kind];
  if (!style) return <span className="file-card muted">알 수 없는 카드</span>;
  const fields = Array.isArray(card.fields) ? card.fields : [];
  const docId = docIdOf(card);
  const doc = docId ? demo?.state.approvals.find((d) => d.id === docId) : null;
  const hasStatusField = fields.some(([k]) => k === '상태');
  const noticeId = card.kind === 'notice' ? fields.find(([k]) => k === NOTICE_FIELD)?.[1] : null;
  const shown = noticeId ? fields.filter(([k]) => k !== NOTICE_FIELD) : fields;
  return (
    <span className={`work-card tone-${style.tone}`}>
      <span className="work-card-head">
        <span className="work-card-kind">{style.label}</span>
      </span>
      <strong className="work-card-title">{card.title}</strong>
      {shown.length > 0 && (
        <span className="work-card-fields">
          {shown.map(([k, v]) => (
            <span key={k} className="work-card-row">
              <span className="work-card-k">{k}</span>
              <span className="work-card-v">{k === '상태' && doc ? <span className={`tt-status-${doc.status}`}>{statusLabel(doc)}</span> : v}</span>
            </span>
          ))}
          {doc && !hasStatusField && (
            <span className="work-card-row">
              <span className="work-card-k">결재 상태</span>
              <span className="work-card-v">
                <span className={`tt-status-${doc.status}`}>{statusLabel(doc)}</span>
              </span>
            </span>
          )}
        </span>
      )}
      {card.note && <span className="work-card-note">{card.note}</span>}
      {noticeId && (
        <Link className="work-card-link" to={`/w/notice?id=${encodeURIComponent(noticeId)}`}>
          공지 열기 →
        </Link>
      )}
      {docId && (
        <Link className="work-card-link" to={`/w/approval?doc=${encodeURIComponent(docId)}`}>
          결재 문서 열기 →
        </Link>
      )}
    </span>
  );
}
