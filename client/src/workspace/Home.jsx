import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { roomTitle } from '../chat/roomTitle.js';
import { useUnread } from '../notifications/useUnread.js';
import { useDemo, todayKey, dateLabel, MEETING_ROOMS } from './demoData.js';
import { useGoogleEvents } from '../google/googleCalendar.js';
import { useMyEvents } from '../calendar/useCalendar.js';
import { FORMS } from './approval.js';
import { useApprovalList } from './approvalApi.js';
import { useNotices } from '../notices/noticeStore.js';

const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const nowHm = () => new Date().toTimeString().slice(0, 5);

// 메인 첫 화면 "오늘" (TeamTalk 시안의 홈 대시보드): 오늘 확인할 것을 한눈에
// 안 읽은 대화는 진짜 숫자, 나머지 카드는 업무 메뉴 시연 데이터
export default function Home({ rooms }) {
  const { user } = useAuth();
  const { counts } = useUnread();
  const { state } = useDemo();
  const t = todayKey();
  const google = useGoogleEvents(t, t); // 구글 캘린더를 연결했으면 오늘 내 구글 일정도 (실제)
  const mine = useMyEvents(t, t); // 캘린더에 저장한 내 일정 (실제)

  const unreadRooms = rooms.filter((r) => counts[r.id] > 0).sort((a, b) => counts[b.id] - counts[a.id]);
  const unreadTotal = unreadRooms.reduce((n, r) => n + counts[r.id], 0);
  const { docs: todo } = useApprovalList('todo'); // 내 결재 차례 (실제, 서버)
  const noticeStore = useNotices();
  const notices = noticeStore.notices.filter((n) => n.forMe && !n.read); // 확인 안 한 공지 (실제, 최근 100개 안)
  const noticeUnread = noticeStore.unread; // 숫자는 서버가 전체에서 센 값 (사이드바와 같음)
  const today = [
    ...state.bookings.filter((b) => b.date === t).map((b) => ({ key: `b${b.id}`, time: hh(b.start), title: b.title, sub: `${MEETING_ROOMS.find((r) => r.id === b.room).name} · ${hh(b.start)}~${hh(b.end)}${b.mine ? ' · 내 예약' : ''}`, kind: '회의', past: b.end <= new Date().getHours() })),
    ...state.events.filter((e) => (e.endDate ? e.date <= t && t <= e.endDate : e.date === t)).map((e) => ({ key: `e${e.id}`, time: e.time, title: e.title, sub: '', kind: '일정' })),
    ...mine.events.map((e) => ({ key: `m${e.id}`, time: e.allDay ? '종일' : e.start, title: e.title, sub: `${e.mine ? '내 일정' : `${e.owner.nickname} 공유`}${e.allDay ? '' : ` · ~${e.end}`}`, kind: '일정', past: !e.allDay && e.end <= nowHm() })),
    ...google.events.map((e) => ({ key: `g${e.id}`, time: e.time, title: e.title, sub: `Google${e.end ? ` · ~${e.end}` : ''}${e.location ? ` · ${e.location}` : ''}`, kind: 'Google', past: !e.allDay && Boolean(e.end) && e.end <= nowHm() })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  const total = unreadRooms.length + todo.length + noticeUnread + today.length;

  return (
    <div className="tt-page tt-home">
      <header className="tt-hello">
        <h1>좋은 하루예요, {user.nickname}님</h1>
        <p className="muted">
          {dateLabel(t)} · 오늘 확인할 일이 <strong>{total}건</strong> 있어요
        </p>
      </header>

      <div className="tt-stats">
        <Stat n={unreadTotal} label="안 읽은 메시지" tone="blue" real />
        <Stat n={todo.length} label="결재 대기" tone="rose" to="/w/approval" />
        <Stat n={noticeUnread} label="확인할 공지" tone="amber" to="/w/notice" real />
        <Stat n={today.length} label="오늘 일정" tone="green" to="/w/calendar" />
      </div>

      <div className="tt-grid">
        <section className="tt-card">
          <h2>
            안 읽은 대화 <span className="tt-real">실제</span>
          </h2>
          {unreadRooms.length === 0 ? (
            <p className="muted tt-empty">모두 읽었어요</p>
          ) : (
            <ul className="tt-list">
              {unreadRooms.map((r) => (
                <li key={r.id}>
                  <Link to={`/rooms/${r.id}`}>
                    <span>{roomTitle(r)}</span>
                    <span className="badge-unread">{counts[r.id]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tt-card">
          <h2>
            내 결재 차례 <Link to="/w/approval" className="tt-more-link">결재로 →</Link>
          </h2>
          <ul className="tt-list">
            {todo.map((a) => (
              <li key={a.id}>
                <Link to={`/w/approval?doc=${a.id}`}>
                  <span>
                    <small className="tt-tag">{FORMS[a.form].label}</small> {a.title}
                    <small className="muted"> · {a.drafter}</small>
                  </span>
                  <span className="tt-pill">진행</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="tt-card">
          <h2>
            오늘 일정 <Link to="/w/calendar" className="tt-more-link">캘린더 →</Link>
          </h2>
          {today.length === 0 ? (
            <p className="muted tt-empty">오늘 일정이 없어요</p>
          ) : (
            <ul className="tt-list tt-start">
              {today.map((e) => (
                <li key={e.key} className={e.past ? 'past' : ''}>
                  <span className="tt-time">{e.time}</span>
                  <span>
                    {e.title}
                    {e.sub && <small className="muted"> · {e.sub}</small>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tt-card">
          <h2>
            확인 안 한 공지 <span className="tt-real">실제</span> <Link to="/w/notice" className="tt-more-link">공지로 →</Link>
          </h2>
          {notices.length === 0 && <p className="muted tt-empty">새 공지를 모두 읽었어요</p>}
          <ul className="tt-list">
            {notices.slice(0, 5).map((n) => (
              <li key={n.id}>
                <Link to={`/w/notice?id=${n.id}`}>
                  <span>
                    {n.must && <small className="tt-tag red">필독</small>} {n.title}
                  </span>
                  <small className="muted">
                    {n.scope === 'all' ? '전체' : n.department} · {n.author?.nickname ?? ''}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="tt-card tt-guide">
        <h2>이 초안에서 해 볼 수 있는 것</h2>
        <ul>
          <li>
            <span className="tt-real">실제</span> 왼쪽 <strong>부서방 · 단체 채팅 · 1:1 대화</strong>에서 실시간 대화 · 읽음 숫자 · 반응 · 수정/삭제, <strong>AI 봇</strong> 질문
          </li>
          <li>
            <span className="tt-real">실제</span> 대화 중 오른쪽 <strong>물풍선</strong> → 드라이브 패널에서 파일·폴더를 채팅창으로 <strong>끌어다 놓기</strong> (폴더 카드도 보는 사람 권한으로 확인)
          </li>
          <li>
            <span className="tt-real">실제</span> 입력칸에 <strong>/</strong> → 휴가 신청 · 회의실 예약 · 주간보고 · 공지를 <strong>카드 메시지</strong>로 보내기
          </li>
          <li>
            <span className="tt-proto">시연</span> 업무 메뉴(결재 · 회의실 · 주간보고 · 요청)는 예시 데이터 — 새로고침하면 처음으로 (공지 · 캘린더는 실제)
          </li>
          <li>
            <span className="tt-real">실제</span> 위쪽 <strong>드라이브 · 편집기</strong> 페이지로 가면 폴더 관리·편집, 채팅은 오른쪽 아래 말풍선 버튼
          </li>
        </ul>
      </section>
    </div>
  );
}

function Stat({ n, label, tone, to, real }) {
  const body = (
    <>
      <strong>{n}</strong>
      <span>
        {label} {real ? <span className="tt-real">실제</span> : <span className="tt-proto">시연</span>}
      </span>
    </>
  );
  return to ? (
    <Link to={to} className={`tt-stat tone-${tone}`}>
      {body}
    </Link>
  ) : (
    <div className={`tt-stat tone-${tone}`}>{body}</div>
  );
}
