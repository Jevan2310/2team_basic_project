import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import DatePicker from '../components/common/DatePicker.jsx';
import Icon from '../calendar/Icon.jsx';
import UpcomingPager from '../calendar/UpcomingPager.jsx';
import { dayTitle } from '../calendar/dates.js';
import { todayKey, shiftDay } from '../workspace/demoData.js';
import { useMeetingRooms, useDayBookings, useMyMeetings, meetingApi, SLOTS, MEETING_LIMITS, toMin, toHM, nowHM, lengthLabel } from './meetingStore.js';
import BookingDialog from './BookingDialog.jsx';
import BookingDetail from './BookingDetail.jsx';
import RoomAdmin from './RoomAdmin.jsx';
import MeetingGuide from './MeetingGuide.jsx';
import './meetings.css';

// 회의실 예약 (실제 저장, /api/meetings)
// - 위: 날짜 고르기 + 시간표 (회의실 × 08:00~20:00, 30분 칸). 빈 칸을 누르거나 끌어서 시간을 고르면 예약 창
// - 예약 칸을 누르면 자세히 (고치기·취소·참석 빠지기·Google 캘린더)
// - 아래: 내 예약 · 초대받은 회의 (오늘부터 60일, 6개씩 넘기기)
// - 관리자: 회의실 관리 (추가·고치기·잠시 닫기·지우기)
// ?id=예약번호 로 열면 그 예약의 날짜로 가서 자세히 (채팅 카드·캘린더·홈에서)
// chatRooms: 예약하면서 카드로 알릴 수 있는 채팅방, toast: 아래 짧은 안내
const SIDE_PER_PAGE = 6;

export default function MeetingPage({ rooms: chatRooms, toast }) {
  const { token } = useAuth();
  const [params, setParams] = useSearchParams();
  const today = todayKey();
  const [date, setDate] = useState(today);
  const { rooms, canManage, loaded: roomsLoaded, error: roomsError } = useMeetingRooms();
  const { bookings, loaded, error } = useDayBookings(date);
  const mine = useMyMeetings(today, shiftDay(today, 60));
  const [editor, setEditor] = useState(null); // { booking } 고치기 | { initial } 새 예약
  const [detail, setDetail] = useState(null); // 보고 있는 예약 (서버에서 바뀌면 시간표 값으로 새로)
  const [admin, setAdmin] = useState(false);
  const [guide, setGuide] = useState(false);

  // ?id= 로 들어오면 그 예약으로 (한 번 쓰고 주소에서 뺌)
  const linkId = params.get('id');
  useEffect(() => {
    if (!linkId || !token) return undefined;
    let alive = true;
    meetingApi
      .get(token, linkId)
      .then((b) => {
        if (!alive) return;
        setDate(b.date);
        setDetail(b);
      })
      .catch((err) => alive && toast(err.status === 404 ? '취소됐거나 없는 예약이에요.' : err.message))
      .finally(() => {
        if (!alive) return;
        const next = new URLSearchParams(params);
        next.delete('id');
        setParams(next, { replace: true });
      });
    return () => {
      alive = false;
    };
  }, [linkId, token, params, setParams, toast]);

  // 보고 있던 예약이 그사이 취소됐으면 (그날 시간표를 다 받았는데 없음) 창을 닫은 것으로
  const gone = detail && loaded && detail.date === date && !bookings.some((b) => b.id === detail.id);
  const shown = detail && !gone ? (bookings.find((b) => b.id === detail.id) ?? mine.bookings.find((b) => b.id === detail.id) ?? detail) : null;
  const upcoming = mine.bookings.filter((b) => !b.past);
  const myToday = bookings.filter((b) => b.mine || b.invited).length;

  const openNew = (initial = {}) => setEditor({ initial: { date, ...initial } });
  const openBooking = (b) => {
    if (b.date !== date) setDate(b.date);
    setDetail(b);
  };

  return (
    <div className="tt-page mt-page">
      <header className="mt-head">
        <h1>회의실 예약</h1>
        {/* 사용법은 제목 바로 옆 (공문 · 결재 · 주간보고 · 캘린더와 같은 자리) */}
        <button type="button" className="mt-iconbtn" onClick={() => setGuide(true)} aria-label="회의실 예약 사용법" data-tip="사용법">
          <Icon name="help" size={20} />
        </button>
        <div className="mt-tools">
          {canManage && (
            <button type="button" className="mt-ghost-btn" onClick={() => setAdmin(true)}>
              회의실 관리
            </button>
          )}
          <button type="button" className="mt-primary-btn" onClick={() => openNew()} disabled={!rooms.some((r) => r.open)}>
            ＋ 예약하기
          </button>
        </div>
      </header>

      <div className="mt-datebar">
        <div className="mt-datenav">
          <button type="button" className="mt-arrow" onClick={() => setDate(shiftDay(date, -1))} aria-label="전날">
            <Chevron d="M15 6l-6 6 6 6" />
          </button>
          <DatePicker value={date} onChange={(d) => d && setDate(d)} ariaLabel="날짜 고르기" />
          <button type="button" className="mt-arrow" onClick={() => setDate(shiftDay(date, 1))} aria-label="다음날">
            <Chevron d="M9 6l6 6-6 6" />
          </button>
          <button type="button" className="mt-today" onClick={() => setDate(today)} disabled={date === today}>
            오늘
          </button>
        </div>
        <p className="mt-daysum muted">
          {loaded ? (
            <>
              예약 <strong>{bookings.length}</strong>건{myToday > 0 && <> · 내 회의 <strong>{myToday}</strong>건</>}
            </>
          ) : (
            ' '
          )}
        </p>
      </div>

      {(error || roomsError) && <p className="form-error">{error || roomsError}</p>}
      {roomsLoaded && rooms.length === 0 ? (
        <p className="muted mt-empty">아직 회의실이 없어요.{canManage ? ' "회의실 관리"에서 추가해 주세요.' : ' 관리자에게 요청해 주세요.'}</p>
      ) : (
        <Timetable rooms={rooms} bookings={bookings} date={date} onPick={(roomId, start, end) => openNew({ roomId, start, end })} onOpen={openBooking} />
      )}
      <p className="mt-legend muted">
        <span className="mt-sw mine" /> 내 예약 <span className="mt-sw invited" /> 초대받음 <span className="mt-sw other" /> 다른 사람 · 빈 칸을 누르거나 끌어서 예약
      </p>

      <section className="mt-mine" aria-labelledby="mt-mine-title">
        <h2 id="mt-mine-title">
          내 예약 · 초대 <span className="mt-count">{upcoming.length}</span>
        </h2>
        <UpcomingPager
          items={upcoming}
          perPage={SIDE_PER_PAGE}
          label="내 예약 페이지"
          empty="앞으로 60일 안에 내 예약이나 초대받은 회의가 없어요."
          renderItem={(b, i, list) => (
            <li key={b.id} className="mt-mine-item">
              {(i === 0 || list[i - 1].date !== b.date) && <span className={`mt-mine-day ${b.date === today ? 'today' : ''}`}>{b.date === today ? `오늘 · ${dayTitle(b.date)}` : dayTitle(b.date)}</span>}
              <button type="button" className={`mt-mine-row ${b.mine ? 'mine' : 'invited'}`} onClick={() => openBooking(b)}>
                <span className="mt-mine-time">
                  {b.start}
                  <small>~{b.end}</small>
                </span>
                <span className="mt-mine-bar" aria-hidden="true" />
                <span className="mt-mine-text">
                  <strong>{b.title}</strong>
                  <small>
                    {b.room.name}
                    {b.mine ? ' · 내 예약' : ` · ${b.owner.nickname} 초대`}
                    {b.seriesId ? ' · 매주' : ''}
                    {b.attendees.length > 0 && ` · ${b.attendees.length + 1}명`}
                  </small>
                </span>
              </button>
            </li>
          )}
        />
      </section>

      {editor && (
        <BookingDialog
          booking={editor.booking}
          initial={editor.initial}
          chatRooms={chatRooms}
          onClose={() => setEditor(null)}
          onSaved={(msg, first) => {
            toast(msg);
            if (first && first.date !== date) setDate(first.date);
          }}
        />
      )}
      {shown && !editor && (
        <BookingDetail
          booking={shown}
          onClose={() => setDetail(null)}
          onEdit={() => setEditor({ booking: shown })}
          onDone={(msg) => {
            toast(msg);
            setDetail(null);
          }}
        />
      )}
      {admin && <RoomAdmin rooms={rooms} onClose={() => setAdmin(false)} toast={toast} />}
      {guide && <MeetingGuide onClose={() => setGuide(false)} />}
    </div>
  );
}

const Chevron = ({ d }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

// ── 시간표: 회의실(줄) × 30분 칸(열) ──
// 빈 칸: 누르면 1시간(뒤가 막혔으면 30분), 끌면 끈 만큼 → onPick(roomId, start, end)
// 예약 칸: 누르면 onOpen(booking). 지난 시간·닫은 회의실은 못 누름
function Timetable({ rooms, bookings, date, onPick, onOpen }) {
  const today = todayKey();
  const [now, setNow] = useState(nowHM);
  useEffect(() => {
    const id = setInterval(() => setNow(nowHM()), 60_000);
    return () => clearInterval(id);
  }, []);
  const [sel, setSel] = useState(null); // { roomId, a, b } 끌고 있는 칸 번호
  const dragging = useRef(null);
  const skipClick = useRef(false);

  const pastSlot = (i) => date < today || (date === today && toMin(SLOTS[i]) + MEETING_LIMITS.step <= toMin(now));
  const byRoom = new Map(rooms.map((r) => [r.id, bookings.filter((b) => b.room.id === r.id)]));
  const busy = (roomId, i) => (byRoom.get(roomId) ?? []).some((b) => b.start <= SLOTS[i] && SLOTS[i] < b.end);
  const free = (room, i) => room.open && !pastSlot(i) && !busy(room.id, i);

  const finish = (roomId, a, b) => {
    const lo = Math.min(a, b);
    let hi = Math.max(a, b);
    const room = rooms.find((r) => r.id === roomId);
    if (lo === hi && room && hi + 1 < SLOTS.length && free(room, hi + 1)) hi += 1; // 한 칸만 눌렀으면 1시간
    onPick(roomId, SLOTS[lo], toHM(toMin(SLOTS[hi]) + MEETING_LIMITS.step));
  };

  // 끌기: 누른 칸부터 손가락·마우스가 있는 칸까지 (사이에 막힌 칸이 있으면 거기까지)
  useEffect(() => {
    const move = (e) => {
      const d = dragging.current;
      if (!d) return;
      const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-slot]');
      if (!cell || Number(cell.dataset.room) !== d.roomId) return;
      const target = Number(cell.dataset.slot);
      const room = rooms.find((r) => r.id === d.roomId);
      const step = target >= d.a ? 1 : -1;
      let b = d.a;
      while (b !== target && free(room, b + step)) b += step;
      if (b !== d.b) {
        d.b = b;
        setSel({ ...d });
      }
    };
    const up = () => {
      const d = dragging.current;
      if (!d) return;
      dragging.current = null;
      setSel(null);
      skipClick.current = true; // 뒤따라오는 click 은 무시 (이미 열었음)
      setTimeout(() => (skipClick.current = false), 0);
      finish(d.roomId, d.a, d.b);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  // 시간표가 옆으로 넘칠 때: 오늘은 지금 1시간 전, 다른 날은 9시가 왼쪽 끝에 오게
  const scroller = useRef(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const slotW = (el.scrollWidth - el.querySelector('.mt-corner').offsetWidth) / SLOTS.length;
    const from = date === today ? Math.max(0, (toMin(nowHM()) - 60 - toMin(MEETING_LIMITS.open)) / MEETING_LIMITS.step) : 2;
    el.scrollLeft = Math.floor(from) * slotW;
  }, [date, today]);

  const nowLeft = date === today && now >= MEETING_LIMITS.open && now < MEETING_LIMITS.close ? (toMin(now) - toMin(MEETING_LIMITS.open)) / (toMin(MEETING_LIMITS.close) - toMin(MEETING_LIMITS.open)) : null;

  return (
    <div className="mt-scroll" ref={scroller}>
      <div className="mt-grid" style={{ '--slots': SLOTS.length }} role="grid" aria-label="회의실 시간표">
        <div className="mt-corner" />
        {SLOTS.map((s, i) =>
          s.endsWith(':00') ? (
            <div key={s} className="mt-hour" style={{ gridColumn: `${i + 2} / span 2` }}>
              {Number(s.slice(0, 2))}시
            </div>
          ) : null,
        )}
        {rooms.map((room, r) => {
          const row = r + 2;
          const list = byRoom.get(room.id) ?? [];
          return [
            <div key={`room-${room.id}`} className={`mt-room ${room.open ? '' : 'closed'}`} style={{ gridRow: row }}>
              <strong>{room.name}</strong>
              <small>
                {[room.location, `${room.capacity}명`].filter(Boolean).join(' · ')}
                {!room.open && <span className="mt-closed-tag">잠시 닫음</span>}
              </small>
              {room.equipment && <small className="mt-equip">{room.equipment}</small>}
            </div>,
            ...SLOTS.map((s, i) => {
              if (busy(room.id, i)) return null;
              const ok = free(room, i);
              const picked = sel && sel.roomId === room.id && i >= Math.min(sel.a, sel.b) && i <= Math.max(sel.a, sel.b);
              return (
                <button
                  key={`${room.id}-${s}`}
                  type="button"
                  className={`mt-slot ${s.endsWith(':00') ? 'hour' : 'half'} ${ok ? '' : room.open ? 'past' : 'closed'} ${picked ? 'picked' : ''}`}
                  style={{ gridRow: row, gridColumn: i + 2 }}
                  data-room={room.id}
                  data-slot={i}
                  disabled={!ok}
                  aria-label={`${room.name} ${s} 예약`}
                  onPointerDown={(e) => {
                    if (!ok || e.button !== 0) return;
                    e.preventDefault();
                    e.currentTarget.releasePointerCapture?.(e.pointerId); // 터치로 끌어도 옆 칸이 잡히게
                    dragging.current = { roomId: room.id, a: i, b: i };
                    setSel({ roomId: room.id, a: i, b: i });
                  }}
                  onClick={() => {
                    if (skipClick.current) return;
                    finish(room.id, i, i); // 키보드(Enter·Space)
                  }}
                >
                  <span aria-hidden="true">＋</span>
                </button>
              );
            }),
            ...list.map((b) => {
              const i = Math.max(0, SLOTS.indexOf(b.start));
              const span = Math.max(1, (toMin(b.end) - toMin(b.start)) / MEETING_LIMITS.step);
              return (
                <button
                  key={`b-${b.id}`}
                  type="button"
                  className={`mt-book ${b.mine ? 'mine' : b.invited ? 'invited' : 'other'} ${b.past ? 'past' : ''} ${span === 1 ? 'tiny' : ''} ${span <= 2 ? 'short' : ''}`}
                  style={{ gridRow: row, gridColumn: `${i + 2} / span ${span}` }}
                  onClick={() => onOpen(b)}
                  title={`${b.title} · ${b.start}~${b.end} · ${b.owner.nickname}`}
                >
                  <strong>{b.title}</strong>
                  <small>
                    {b.owner.nickname} · {b.start}~{b.end}
                    {span > 2 && ` (${lengthLabel(b.start, b.end)})`}
                  </small>
                </button>
              );
            }),
          ];
        })}
        {nowLeft !== null && <div className="mt-now" style={{ '--x': nowLeft }} aria-hidden="true" />}
      </div>
    </div>
  );
}
