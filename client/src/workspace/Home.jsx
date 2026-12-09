import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { roomTitle } from '../chat/roomTitle.js';
import { useUnread } from '../notifications/useUnread.js';
import { useDemo, todayKey, dateLabel } from './demoData.js';
import { useMyMeetings } from '../meetings/meetingStore.js';
import { useReportOverview, deadlineText, todayStr } from '../reports/reportStore.js';
import { useDocList, dueLabel } from '../documents/docStore.js';
import { useGoogleEvents } from '../google/googleCalendar.js';
import { useMyEvents } from '../calendar/useCalendar.js';
import { FORMS } from './approval.js';
import { useApprovalList } from './approvalApi.js';
import { useNotices } from '../notices/noticeStore.js';

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const isTime = (t) => /^\d{2}:\d{2}/.test(t ?? '');
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');
const SOON_MIN = 30; // "지금 할 일"에 넣을 일정: 30분 안에 시작
const TODO_MAX = 5; // 공지 · 결재 · 일정을 합쳐 위에서 5줄까지, 넘으면 "더 보기"
const UNREAD_MAX = 5; // 안 읽은 대화 카드도 5개까지, 넘으면 "더 보기"

// 실제 / 시연 표시: 개발 서버에서만 (발표 · 배포 화면에서는 숨김)
function Tag({ real }) {
  if (!import.meta.env.DEV) return null;
  return real ? <span className="tt-real">실제</span> : <span className="tt-proto">시연</span>;
}

// 1분마다 다시 그려서 "지금" 선 · 지난 일정 흐림 · "N분 뒤"를 맞춘다
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// 메인 첫 화면 "오늘" (A안 · 2026-12-08 결정): 맨 위 "지금 할 일" → 얇은 숫자 줄 → 오늘 일정 | 대화 · 결재 · 공지
// 안 읽은 대화 · 공지 · 캘린더 · 결재 · 회의실 예약은 실제
export default function Home({ rooms }) {
  const { user } = useAuth();
  const { counts } = useUnread();
  const { state } = useDemo();
  const now = useNow();
  const nowHm = hm(now);
  const t = todayKey();
  const google = useGoogleEvents(t, t); // 구글 캘린더를 연결했으면 오늘 내 구글 일정도 (실제)
  const mine = useMyEvents(t, t); // 캘린더에 저장한 내 일정 (실제)
  const meetings = useMyMeetings(t, t); // 오늘 내 회의실 예약 · 초대받은 회의 (실제)
  const report = useReportOverview('').data; // 이번 주 주간보고 (실제)
  const myDocs = useDocList({ status: 'open', mine: 'assigned' }).data?.docs ?? []; // 내 담당 처리 중 공문 (실제)

  const unreadRooms = rooms.filter((r) => counts[r.id] > 0).sort((a, b) => counts[b.id] - counts[a.id]);
  const unreadTotal = unreadRooms.reduce((n, r) => n + counts[r.id], 0);
  const { docs: todo } = useApprovalList('todo'); // 내 결재 차례 (실제, 서버)
  const noticeStore = useNotices();
  const notices = noticeStore.notices.filter((n) => n.forMe && !n.read); // 확인 안 한 공지 (실제, 최근 100개 안)
  const noticeUnread = noticeStore.unread; // 숫자는 서버가 전체에서 센 값 (사이드바와 같음)
  const today = [
    ...meetings.bookings.map((b) => ({ key: `r${b.id}`, time: b.start, title: b.title, where: b.room.name, sub: `${b.room.name} · ${b.start}~${b.end} · ${b.mine ? '내 예약' : `${b.owner.nickname} 초대`}`, past: b.end <= nowHm, to: `/w/meeting?id=${b.id}` })),
    ...state.events.filter((e) => (e.endDate ? e.date <= t && t <= e.endDate : e.date === t)).map((e) => ({ key: `e${e.id}`, time: e.time, title: e.title, where: '', sub: '' })),
    ...mine.events.map((e) => ({ key: `m${e.id}`, time: e.allDay ? '종일' : e.start, title: e.title, where: e.mine ? '내 일정' : `${e.owner.nickname} 공유`, sub: `${e.mine ? '내 일정' : `${e.owner.nickname} 공유`}${e.allDay ? '' : ` · ~${e.end}`}`, past: !e.allDay && e.end <= nowHm })),
    ...google.events.map((e) => ({ key: `g${e.id}`, time: e.time, title: e.title, where: e.location || 'Google', sub: `Google${e.end ? ` · ~${e.end}` : ''}${e.location ? ` · ${e.location}` : ''}`, past: !e.allDay && Boolean(e.end) && e.end <= nowHm })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  // "지금" 선 자리: 아직 시작 안 한 첫 시각 일정 앞 → 없으면 시각 없는 일정(종일) 앞 → 없으면 맨 뒤. 시각 일정이 없으면 선도 없음
  const timed = today.filter((e) => isTime(e.time));
  let lineAt = -1;
  if (timed.length > 0) {
    lineAt = today.findIndex((e) => isTime(e.time) && e.time >= nowHm);
    if (lineAt < 0) lineAt = today.findIndex((e) => !isTime(e.time));
    if (lineAt < 0) lineAt = today.length;
  }

  // 지금 할 일: 내 결재 차례 + 안 읽은 필독 공지 + 30분 안에 시작할 일정 (최대 5줄)
  const nowMin = toMin(nowHm);
  const soon = timed.filter((e) => {
    const d = toMin(e.time) - nowMin;
    return d >= 0 && d <= SOON_MIN;
  });
  // 순서: 공지(필독 먼저, 한 공지는 한 줄만) → 결재 → 주간보고 → 공문 → 곧 시작할 일정. 안 읽은 대화는 아래 "안 읽은 대화" 카드에서
  const noticeRows = [...notices].sort((a, b) => Number(b.must) - Number(a.must));
  const actions = [
    ...noticeRows.map((n) => ({ key: `n${n.id}`, kind: n.must ? 'notice must' : 'notice', label: n.must ? '필독' : '공지', title: n.title, who: n.scope === 'all' ? '전체 공지' : n.department, when: n.author?.nickname ?? '', to: `/w/notice?id=${n.id}` })),
    ...todo.map((a) => ({ key: `a${a.id}`, kind: 'approval', label: '결재', title: a.title, who: a.drafter, when: md(a.date), to: `/w/approval?doc=${a.id}` })),
    // 주간보고: 목요일부터(또는 마감이 지났는데) 아직 안 냈으면 · 팀장·관리자는 확인할 보고가 있으면
    ...(report && report.mine?.status !== 'submitted' && (now.getDay() >= 4 || now.getDay() === 0 || report.closed)
      ? [{ key: 'report-mine', kind: 'report', label: '보고', title: '이번 주 주간보고 쓰기', who: report.mine ? '임시 저장' : '아직 안 씀', when: deadlineText(report.deadline, report.closed, todayStr()), to: '/w/report?write=1' }]
      : []),
    // 공문: 내 담당 중 회신 기한이 3일 안이거나 지난 것, 기한 없으면 아직 접수 상태인 것
    ...myDocs
      .filter((d) => (d.dueIn !== null && d.dueIn <= 3) || (d.dueIn === null && d.status === '접수'))
      .sort((a, b) => (a.dueIn ?? 99) - (b.dueIn ?? 99))
      .map((d) => ({ key: `doc${d.id}`, kind: 'document', label: '공문', title: d.title, who: d.org, when: dueLabel(d) || d.status, to: `/w/request?id=${d.id}` })),
    ...(report?.team?.toCheck ? [{ key: 'report-check', kind: 'report', label: '보고', title: `확인할 주간보고 ${report.team.toCheck}건`, who: report.team.department, when: '', to: '/w/report' }] : []),
    ...soon.map((e) => {
      const d = toMin(e.time) - nowMin;
      return { key: `s${e.key}`, kind: 'event', label: '일정', title: e.title, who: e.where, when: d === 0 ? '지금 시작' : `${d}분 뒤`, soon: true, to: e.to ?? '/w/calendar', go: e.time };
    }),
  ];
  const [showAll, setShowAll] = useState(false); // 5줄(TODO_MAX) 넘으면 "더 보기"로 나머지까지
  const [showAllRooms, setShowAllRooms] = useState(false);
  const roomsHidden = Math.max(0, unreadRooms.length - UNREAD_MAX);
  const roomsShown = showAllRooms ? unreadRooms : unreadRooms.slice(0, UNREAD_MAX);
  const hidden = Math.max(0, actions.length - TODO_MAX);
  const shown = showAll ? actions : actions.slice(0, TODO_MAX);

  return (
    <div className="tt-page tt-home">
      <header className="tt-hello">
        <h1>좋은 하루예요, {user.nickname}님</h1>
        <p className="muted">
          {dateLabel(t)}
        </p>
      </header>

      <section className="tt-todo" aria-labelledby="tt-todo-title">
        <h2 id="tt-todo-title">
          지금 할 일 <span className="tt-todo-count">{actions.length}</span>
        </h2>
        {shown.length === 0 ? (
          <p className="tt-todo-empty">오늘 급한 일은 없어요</p>
        ) : (
          <ul className="tt-todo-list">
            {shown.map((x) => {
              const cells = (
                <>
                  <span className="tt-todo-cell">
                    <b className={`tt-todo-kind ${x.kind}`}>{x.label}</b>
                  </span>
                  <span className="tt-todo-cell tt-todo-title">{x.title}</span>
                  <span className="tt-todo-cell muted">{x.who}</span>
                  <span className={`tt-todo-cell ${x.soon ? 'tt-todo-soon' : 'muted'}`}>{x.when}</span>
                  <span className="tt-todo-cell tt-todo-go">
                    {x.go && <span className="muted">{x.go}</span>}
                  </span>
                </>
              );
              // 공지 · 결재 · 일정: 버튼 없이 줄 전체를 눌러 그 공지 · 문서 · 캘린더로
              return (
                <li key={x.key}>
                  <Link to={x.to} className="tt-todo-row tt-todo-link">
                    {cells}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {hidden > 0 && (
          <button type="button" className="tt-todo-more" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? '접기' : `＋${hidden}개 더 보기`}
          </button>
        )}
      </section>

      <div className="tt-stats">
        <Stat n={unreadTotal} label="안 읽은 메시지" tone="blue" to={unreadRooms[0] ? `/rooms/${unreadRooms[0].id}` : '/chat'} real />
        <Stat n={todo.length} label="결재 대기" tone="rose" to="/w/approval" real />
        <Stat n={noticeUnread} label="확인할 공지" tone="amber" to="/w/notice" real />
        <Stat n={today.length} label="오늘 일정" tone="green" to="/w/calendar" real />
      </div>

      <div className="tt-home-grid">
        <section className="tt-card tt-home-today">
          <h2>
            오늘 일정 <Link to="/w/calendar" className="tt-more-link">캘린더 →</Link>
          </h2>
          {today.length === 0 ? (
            <p className="muted tt-empty">오늘 일정이 없어요</p>
          ) : (
            <ul className="tt-list tt-start">
              {today.map((e, i) => (
                <Fragment key={e.key}>
                  {i === lineAt && <NowLine nowHm={nowHm} />}
                  <li className={e.past ? 'past' : ''}>
                    <span className="tt-time">{e.time}</span>
                    <span>
                      {e.title}
                      {e.sub && <small className="muted"> · {e.sub}</small>}
                    </span>
                  </li>
                </Fragment>
              ))}
              {lineAt === today.length && <NowLine nowHm={nowHm} />}
            </ul>
          )}
        </section>

        <div className="tt-home-side">
          <section className="tt-card">
            <h2>
              안 읽은 대화 <Tag real />
            </h2>
            {unreadRooms.length === 0 ? (
              <p className="muted tt-empty">모두 읽었어요</p>
            ) : (
              <ul className="tt-list">
                {roomsShown.map((r) => (
                  <li key={r.id}>
                    <Link to={`/rooms/${r.id}`}>
                      <span>{roomTitle(r)}</span>
                      <span className="badge-unread">{counts[r.id]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {roomsHidden > 0 && (
              <button type="button" className="tt-todo-more" aria-expanded={showAllRooms} onClick={() => setShowAllRooms((v) => !v)}>
                {showAllRooms ? '접기' : `＋${roomsHidden}개 더 보기`}
              </button>
            )}
          </section>

          <section className="tt-card">
            <h2>
              내 결재 차례 <Tag real /> <Link to="/w/approval" className="tt-more-link">결재로 →</Link>
            </h2>
            {todo.length === 0 ? (
              <p className="muted tt-empty">결재할 문서가 없어요</p>
            ) : (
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
            )}
          </section>

        </div>
      </div>

      <details className="tt-card tt-guide">
        <summary>처음이라면 — 이 초안에서 해 볼 수 있는 것</summary>
        <ul>
          <li>
            <Tag real /> 왼쪽 <strong>부서방 · 단체 채팅 · 1:1 대화</strong>에서 실시간 대화 · 읽음 숫자 · 반응 · 수정/삭제, <strong>AI 봇</strong> 질문
          </li>
          <li>
            <Tag real /> 대화 중 오른쪽 <strong>물풍선</strong> → 드라이브 패널에서 파일·폴더를 채팅창으로 <strong>끌어다 놓기</strong> (폴더 카드도 보는 사람 권한으로 확인)
          </li>
          <li>
            <Tag real /> 입력칸에 <strong>/</strong> → 휴가 신청 · 회의실 예약 · 주간보고 · 공지를 <strong>카드 메시지</strong>로 보내기
          </li>
          <li>
            <Tag /> 업무 메뉴(주간보고 · 요청)는 예시 데이터 — 새로고침하면 처음으로 (공지 · 캘린더 · 결재 · 회의실은 실제)
          </li>
          <li>
            <Tag real /> 왼쪽 아이콘 줄의 <strong>드라이브 · 편집기</strong>로 가면 폴더 관리·편집, 채팅은 오른쪽 아래 말풍선 버튼
          </li>
        </ul>
      </details>
    </div>
  );
}

function NowLine({ nowHm }) {
  return (
    <li className="tt-now" aria-label={`지금 ${nowHm}`}>
      <span className="tt-now-label">지금 {nowHm}</span>
      <span className="tt-now-bar" aria-hidden="true" />
    </li>
  );
}

function Stat({ n, label, tone, to, real }) {
  const body = (
    <>
      <strong>{n}</strong>
      <span>
        {label} <Tag real={real} />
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
