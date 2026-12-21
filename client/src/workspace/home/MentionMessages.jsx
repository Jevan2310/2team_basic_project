import { Link } from 'react-router-dom';
import { TYPE_LABEL, timeLabel } from './homeData.js';

// 홈 오른쪽 "나를 언급한 메시지" (2026-12-21 홈 개편 2차 — 미리보기처럼 즐겨찾기 위)
//   채팅에서 @이름 으로 나를 부른 글 최근 3개. 누르면 그 방으로
//   미확인 = 서버가 안 읽었다고 한 글 중, 그 방에 아직 안 읽은 글이 남은 것 (방을 열어 읽으면 바로 빠짐)
const SHOW = 3;

export default function MentionMessages({ mentions, counts, error }) {
  const unread = (m) => !m.read && (counts[m.roomId] ?? 0) > 0;
  const total = mentions.filter(unread).length;
  const list = mentions.slice(0, SHOW);

  return (
    <section className="hr-section" aria-labelledby="hr-mention-title">
      <h2 id="hr-mention-title" className="hr-title">
        나를 언급한 메시지 <span className="hr-title-sub">(미확인 {total}건)</span>
      </h2>
      {error ? (
        <p className="hr-empty">{error}</p>
      ) : list.length === 0 ? (
        <p className="hr-empty">나를 언급한 메시지가 없습니다. 채팅에서 @이름 으로 부르면 여기에 보여요.</p>
      ) : (
        <ul className="hr-list">
          {list.map((m) => (
            <li key={m.id}>
              <Link to={`/rooms/${m.roomId}`} className={`hr-row hr-unread hr-mention ${unread(m) ? 'new' : 'seen'}`}>
                <span className="hr-unread-top">
                  <span className="hr-type">{TYPE_LABEL[m.roomType] ?? '대화'}</span>
                  <span className="hr-name">
                    {m.user?.nickname ?? '나간 사람'}
                    {m.roomType !== 'direct' && <span className="hr-who"> · {m.roomName}</span>}
                  </span>
                  <time className="hr-time">{timeLabel(m.createdAt)}</time>
                </span>
                <span className="hr-unread-bottom">
                  <span className="hr-preview">{m.content}</span>
                  {unread(m) && <span className="hr-mention-new">미확인</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
