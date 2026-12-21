import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import { useDemo, todayKey } from './demoData.js';
import { useMyMeetings } from '../meetings/meetingStore.js';
import { useReportOverview, deadlineText, todayStr } from '../reports/reportStore.js';
import { useGoogleEvents } from '../google/googleCalendar.js';
import { useMyEvents } from '../calendar/useCalendar.js';
import { useApprovalList } from './approvalApi.js';
import { useNotices } from '../notices/noticeStore.js';
import { isAdmin, isOwner, roleLabel } from '../lib/roles.js';
import { isLead, titleOf } from '../lib/positions.js';
import { useCompany } from '../lib/company.js';
import NoticeTicker from './home/NoticeTicker.jsx';
import UnreadConversations from './home/UnreadConversations.jsx';
import { unreadList } from './home/homeData.js';
import FavoriteConversations from './home/FavoriteConversations.jsx';
import MentionMessages from './home/MentionMessages.jsx';
import { useMentions } from './home/useMentions.js';
import './home/home.css';

// 메인 첫 화면 (2026-12-21 홈 개편 — 미리보기 캔버스 "TAVO 홈 개편 미리보기" 기준)
//   인사 → [한 줄 공지 + 숫자 카드 4개 | 캘린더 · 주간보고 카드] → [안 읽은 메신저 대화 | 나를 언급한 메시지 · 즐겨찾기 대화]
//   예전 "지금 할 일" · 오늘 일정 시간표 · 내 기안 진행 상황 카드는 홈에서만 뺐다 (각 메뉴 화면은 그대로)
//   2차 (같은 날): 오른쪽 즐겨찾기 위에 "나를 언급한 메시지" (채팅 @멘션 — message_mentions)
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const isTime = (t) => /^\d{2}:\d{2}/.test(t ?? '');
const SOON_MIN = 30; // 캘린더 카드에 "N분 뒤"를 붙이는 일정: 30분 안에 시작
const CAL_MAX = 3; // 캘린더 카드는 아직 안 지난 일정 3개까지
const WEEK = '일월화수목금토';

// 직책 배지 색: '임원' 빨강, 팀장급 초록, 나머지 회색 (예전 홈과 같음)
const positionClass = (u) => (titleOf(u) === '임원' ? 'exec' : isLead(u) ? 'lead' : 'staff');

// 1분마다 다시 그려서 시각 · "N분 뒤" · 지난 일정을 맞춘다
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export default function Home({ rooms, onFavorite }) {
  const { user } = useAuth();
  const company = useCompany();
  const { counts } = useUnread();
  const { state } = useDemo();
  const now = useNow();
  const nowHm = hm(now);
  const t = todayKey();
  const google = useGoogleEvents(t, t); // 구글 캘린더를 연결했으면 오늘 내 구글 일정도
  const mine = useMyEvents(t, t); // 캘린더에 저장한 내 일정
  const meetings = useMyMeetings(t, t); // 오늘 내 회의실 예약 · 초대받은 회의
  const reportQ = useReportOverview(''); // 이번 주 주간보고
  const report = reportQ.data;
  const { docs: todo } = useApprovalList('todo'); // 내 결재 차례
  const noticeStore = useNotices();
  const mention = useMentions(); // 나를 언급한 메시지 (2026-12-21)

  const unreadTotal = unreadList(rooms, counts).reduce((n, r) => n + counts[r.id], 0);
  const today = [
    ...meetings.bookings.map((b) => ({ key: `r${b.id}`, time: b.start, title: b.title, where: b.room.name, past: b.end <= nowHm, to: `/w/meeting?id=${b.id}` })),
    ...state.events.filter((e) => (e.endDate ? e.date <= t && t <= e.endDate : e.date === t)).map((e) => ({ key: `e${e.id}`, time: e.time, title: e.title, where: '' })),
    ...mine.events.map((e) => {
      const timed = !e.allDay;
      const endsToday = !e.endDate || e.endDate === t;
      return { key: `m${e.id}`, time: timed && e.date === t ? e.start : '종일', title: e.title, where: e.mine ? '내 일정' : `${e.owner.nickname} 공유`, past: timed && endsToday && e.end <= nowHm };
    }),
    ...google.events.map((e) => ({ key: `g${e.id}`, time: e.time, title: e.title, where: e.location || 'Google', past: !e.allDay && Boolean(e.end) && e.end <= nowHm })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  const nowMin = toMin(nowHm);
  const upcoming = today
    .filter((e) => !e.past)
    .slice(0, CAL_MAX)
    .map((e) => {
      const d = isTime(e.time) ? toMin(e.time) - nowMin : -1;
      return { ...e, soon: d >= 0 && d <= SOON_MIN ? (d === 0 ? '지금 시작' : `${d}분 뒤`) : '' };
    });

  const stats = [
    { label: '안 읽은 메시지', n: unreadTotal, to: '/chat' },
    { label: '결재 대기', n: todo.length, to: '/w/approval' },
    { label: '확인할 공지', n: noticeStore.unread, to: '/w/notice' },
    { label: '오늘 일정', n: today.length, to: '/w/calendar' },
  ];
  const team = report?.team;
  const mineStatus = report?.mine?.status === 'submitted' ? { label: '제출 완료', cls: 'done' } : report?.mine ? { label: '임시 저장', cls: 'todo' } : { label: '아직 안 씀', cls: 'todo' };

  return (
    <div className="tt-page hr">
      <header className="tt-hello hr-hello">
        <h1>
          <span className="tt-hello-co">{company?.name ?? ''}</span> {user.nickname}님
          <span className={`tt-pos ${positionClass(user)}`}>{titleOf(user) || '사원'}</span>
          {isAdmin(user) && <span className={`tt-pos admin ${isOwner(user) ? 'owner' : ''}`}>{roleLabel(user.role)}</span>}
        </h1>
        <p className="hr-date">
          {now.getMonth() + 1}월 {now.getDate()}일 ({WEEK[now.getDay()]}) · {nowHm} · 안녕하세요, 오늘의 업무 현황입니다.
        </p>
      </header>

      <div className="hr-split hr-top">
        <div className="hr-left hr-stack">
          <NoticeTicker notices={noticeStore.notices} />
          <div className="hr-stats">
            {stats.map((s) => (
              <Link key={s.label} to={s.to} className="hr-stat">
                <span className="hr-stat-label">{s.label}</span>
                <strong className={`hr-stat-n ${s.n > 0 ? 'some' : 'zero'}`}>{s.n}</strong>
              </Link>
            ))}
          </div>
        </div>

        <div className="hr-right hr-work">
          <section className="hr-card" aria-labelledby="hr-cal-title">
            <div className="hr-card-head">
              <h2 id="hr-cal-title">캘린더</h2>
              <Link to="/w/calendar">열기 →</Link>
            </div>
            <p className="hr-card-sub">
              {now.getMonth() + 1}월 {now.getDate()}일 ({WEEK[now.getDay()]}) · 오늘 일정 {today.length}건
            </p>
            {upcoming.length === 0 ? (
              <p className="hr-card-empty">{today.length ? '오늘 남은 일정이 없어요' : '오늘 일정이 없어요'}</p>
            ) : (
              <ul className="hr-cal">
                {upcoming.map((e) => (
                  <li key={e.key}>
                    <Link to={e.to ?? '/w/calendar'}>
                      <b>{e.time}</b>
                      <span className="hr-cal-title">
                        {e.title}
                        {e.where && <small> · {e.where}</small>}
                      </span>
                      {e.soon && <span className="hr-soon">{e.soon}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hr-card" aria-labelledby="hr-report-title">
            <div className="hr-card-head">
              <h2 id="hr-report-title">주간보고</h2>
              <Link to="/w/report">열기 →</Link>
            </div>
            {report ? (
              <>
                <p className="hr-card-sub">이번 주 · {deadlineText(report.deadline, report.closed, todayStr())}</p>
                <span className={`hr-chip ${mineStatus.cls}`}>{mineStatus.label}</span>
                {team && (
                  <p className="hr-card-line">
                    팀 제출 <b>{team.submitted}</b> / {team.total}명
                  </p>
                )}
                {team?.toCheck > 0 && (
                  <Link to="/w/report" className="hr-card-line hr-check">
                    확인할 팀 보고 <b>{team.toCheck}</b>건
                  </Link>
                )}
                {report.mine?.status !== 'submitted' && (
                  <Link to="/w/report?write=1" className="hr-card-go">
                    보고 쓰기 →
                  </Link>
                )}
              </>
            ) : (
              <p className="hr-card-empty">{reportQ.error ? '주간보고를 불러오지 못했어요' : '불러오는 중…'}</p>
            )}
          </section>
        </div>
      </div>

      <div className="hr-split hr-main">
        <div className="hr-left">
          <UnreadConversations rooms={rooms} counts={counts} />
        </div>
        <div className="hr-right hr-stack hr-stack-lg">
          <MentionMessages mentions={mention.mentions} counts={counts} error={mention.error} />
          <FavoriteConversations rooms={rooms} counts={counts} onFavorite={onFavorite} />
        </div>
      </div>
    </div>
  );
}
