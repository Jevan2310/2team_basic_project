import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import DatePicker from '../components/common/DatePicker.jsx';
import TimePicker from '../components/common/TimePicker.jsx';
import { PeoplePicker } from '../calendar/SharePicker.jsx';
import { useAuth } from '../auth/useAuth.js';
import { emitAck } from '../lib/socket.js';
import { cleanName } from '../chat/roomTitle.js';
import { useGoogleStatus, addGoogleEvent, googleTemplateUrl } from '../google/googleCalendar.js';
import { todayKey, shiftDay } from '../workspace/demoData.js';
import { dayTitle } from '../calendar/dates.js';
import './meetings.css';
import { useMeetingRooms, useDayBookings, meetingApi, meetingCard, googleEventOf, MEETING_LIMITS, toMin, toHM, nowHM, md, lengthLabel } from './meetingStore.js';

// 회의실 예약 창 (새 예약 · 고치기)
//   booking: 고칠 예약 (없으면 새 예약), initial: { roomId, date, start, end } 처음 값 (시간표에서 고른 칸)
//   chatRooms: 카드로 알릴 수 있는 방 목록 (회의실 화면) / chatRoomId: 이 방에 알림 (채팅 /회의실, 기본 켬)
//   onSaved(안내 글, 첫 예약) → 부른 쪽이 토스트
// 회의실 고르기: 고른 시간에 비었는지 바로 보여 줌 (막힌 회의실은 못 고름). 매주 반복(새 예약만), 참석자 초대, Google 캘린더
const L = MEETING_LIMITS;
const plus = (t, min) => toHM(Math.min(toMin(t) + min, toMin(L.close)));
const lastStart = toHM(toMin(L.close) - L.step);

// 새 예약의 처음 시각: 오늘이면 지금 다음 30분 칸, 아니면 10:00
function firstStart(date) {
  if (date !== todayKey()) return '10:00';
  const m = Math.ceil(toMin(nowHM()) / L.step) * L.step;
  return toHM(Math.min(Math.max(m, toMin(L.open)), toMin(lastStart)));
}

export default function BookingDialog({ booking, initial = {}, chatRooms, chatRoomId, onClose, onSaved }) {
  const { token, user } = useAuth();
  const { rooms } = useMeetingRooms();
  const editing = Boolean(booking);
  const [v, setV] = useState(() => {
    if (booking) {
      return { title: booking.title, roomId: booking.room.id, date: booking.date, start: booking.start, end: booking.end, memo: booking.memo, attendees: booking.attendees.map((p) => p.id) };
    }
    const date = initial.date && initial.date >= todayKey() ? initial.date : todayKey();
    const start = initial.start ?? firstStart(date);
    return { title: '', roomId: initial.roomId ?? null, date, start, end: initial.end ?? plus(start, 60), memo: '', attendees: [] };
  });
  const [repeat, setRepeat] = useState(false);
  const [weeks, setWeeks] = useState(4);
  const [notifyRoom, setNotifyRoom] = useState(chatRoomId ? String(chatRoomId) : '');
  const [toGoogle, setToGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [takenWeeks, setTakenWeeks] = useState(false); // 반복 중 겹치는 주가 있음 → "빼고 예약" 버튼
  const [done, setDone] = useState(null); // 저장은 끝남 (구글 링크를 보여 주거나 카드만 실패) → 버튼이 "닫기"
  const google = useGoogleStatus();
  const set = (key) => (val) => setV((p) => ({ ...p, [key]: val }));

  // 고른 날의 예약 → 회의실마다 그 시간에 비었는지
  const day = useDayBookings(v.date);
  const clash = (roomId) => day.bookings.find((b) => b.room.id === roomId && b.id !== booking?.id && b.start < v.end && v.start < b.end);
  const usable = (r) => (r.open || r.id === booking?.room.id) && !clash(r.id);
  const pickedRoom = rooms.find((r) => r.id === v.roomId && usable(r)) ?? (v.roomId === null ? rooms.find(usable) : null);
  const people = v.attendees.length + 1;
  const pastTime = v.date === todayKey() && v.end <= nowHM();

  const submit = async (skipTaken = false) => {
    if (done) return onClose();
    const title = v.title.trim();
    if (!title) return setError('회의 이름을 적어 주세요.');
    if (v.end <= v.start) return setError('끝나는 시각이 시작보다 늦어야 해요.');
    if (pastTime) return setError('이미 지난 시간이에요. 시간을 바꿔 주세요.');
    if (!pickedRoom) {
      if (!day.loaded) return setError('회의실 예약 현황을 불러오는 중이에요.');
      return setError(rooms.some(usable) ? '고른 회의실은 그 시간에 차 있어요. 비어 있는 회의실을 골라 주세요.' : '그 시간에 비어 있는 회의실이 없어요. 시간을 바꿔 주세요.');
    }
    setBusy(true);
    setError('');
    setTakenWeeks(false);
    const payload = { roomId: pickedRoom.id, date: v.date, start: v.start, end: v.end, title, memo: v.memo, attendees: v.attendees };
    try {
      let list;
      let skipped = [];
      if (editing) {
        list = [await meetingApi.update(token, booking.id, payload)];
      } else {
        const res = await meetingApi.create(token, { ...payload, repeatWeeks: repeat ? weeks : 1, skipTaken });
        list = res.bookings;
        skipped = res.skipped;
      }
      const first = list[0];
      const notes = [];
      // 채팅방 카드 (새 예약만)
      if (!editing && notifyRoom) {
        const sent = await emitAck('message:send-card', { roomId: Number(notifyRoom), card: meetingCard(first, user, list.length) });
        if (!sent.ok) notes.push(`채팅방 카드는 못 보냈어요: ${sent.message}`);
      }
      // Google 캘린더
      let link = null;
      if (toGoogle && google?.connected) {
        if (google.canAdd) {
          try {
            for (const b of list) await addGoogleEvent(token, googleEventOf(b));
          } catch (err) {
            notes.push(`Google 캘린더에는 못 넣었어요: ${err.message}`);
          }
        } else link = googleTemplateUrl(googleEventOf(first));
      }
      const msg = editing
        ? '예약을 고쳤어요.'
        : `${first.room.name} ${md(first.date)} ${first.start}~${first.end} 예약했어요${list.length > 1 ? ` (매주 ${list.length}번)` : ''}${skipped.length ? ` · ${skipped.map(md).join(', ')} 은 겹쳐서 뺐어요` : ''}`;
      onSaved?.(msg, first);
      if (notes.length || link) {
        setDone({ link });
        setError(notes.join(' '));
        setBusy(false);
        return;
      }
      onClose();
    } catch (err) {
      setBusy(false);
      setError(err.message);
      if (err.code === 'taken' && repeat && !editing) setTakenWeeks(true);
    }
  };

  const lastWeek = shiftDay(v.date, (weeks - 1) * 7);
  const myChatRooms = chatRooms ?? [];

  return (
    <Dialog title={editing ? '예약 고치기' : '회의실 예약'} onClose={onClose} wide className="mt-dialog">
      <form
        className="mt-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="mt-field">
          <span>
            회의 이름 <small>{v.title.length} / {L.title}</small>
          </span>
          <input value={v.title} onChange={(e) => set('title')(e.target.value)} maxLength={L.title} autoFocus placeholder="예: 채팅 기능 회의" disabled={Boolean(done)} />
        </label>

        <div className="mt-field">
          <span>언제</span>
          <div className="mt-when">
            <DatePicker value={v.date} onChange={(d) => d && set('date')(d)} min={todayKey()} ariaLabel="날짜" disabled={Boolean(done)} />
            <span className="mt-when-times">
              <TimePicker
                value={v.start}
                min={L.open}
                max={lastStart}
                onChange={(t) => {
                  // 시작을 옮기면 길이는 그대로 (끝이 20:00 을 넘으면 20:00)
                  const len = toMin(v.end) - toMin(v.start);
                  setV((p) => ({ ...p, start: t, end: plus(t, len > 0 ? len : 60) }));
                }}
                ariaLabel="시작 시각"
                disabled={Boolean(done)}
              />
              <span aria-hidden="true">–</span>
              <TimePicker value={v.end} from={v.start} max={L.close} onChange={set('end')} ariaLabel="끝 시각" disabled={Boolean(done)} />
            </span>
            {v.end > v.start && <small className="mt-len">{lengthLabel(v.start, v.end)}</small>}
          </div>
          {pastTime && <small className="mt-warn">이미 지난 시간이에요.</small>}
        </div>

        <div className="mt-field">
          <span>
            회의실 <small>{day.loaded ? `${dayTitle(v.date)} ${v.start}~${v.end} 기준` : '확인하는 중…'}</small>
          </span>
          <div className="mt-rooms" role="radiogroup" aria-label="회의실">
            {rooms.map((r) => {
              const c = clash(r.id);
              const closed = !r.open && r.id !== booking?.room.id;
              const on = pickedRoom?.id === r.id;
              const small = r.capacity < people;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`mt-roomopt ${on ? 'on' : ''} ${c || closed ? 'off' : ''}`}
                  disabled={Boolean(c) || closed || Boolean(done)}
                  onClick={() => set('roomId')(r.id)}
                >
                  <strong>{r.name}</strong>
                  <small>{[r.location, `${r.capacity}명`, r.equipment].filter(Boolean).join(' · ')}</small>
                  <em className={c || closed ? 'busy' : small ? 'warn' : 'free'}>
                    {closed ? '잠시 닫음' : c ? `${c.start}~${c.end} ${c.owner.nickname}` : small ? `${people}명에겐 좁아요` : '비어 있어요'}
                  </em>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-field">
          <span>
            참석자 초대 <small>선택 · 초대한 사람의 캘린더·홈에 보이고 알림이 가요</small>
          </span>
          <PeoplePicker value={v.attendees} onChange={(ids) => set('attendees')(ids.slice(0, L.attendees))} disabled={Boolean(done)} />
        </div>

        <label className="mt-field">
          <span>
            메모 <small>선택</small>
          </span>
          <textarea value={v.memo} onChange={(e) => set('memo')(e.target.value)} maxLength={L.memo} rows={2} placeholder="안건, 준비물 등" disabled={Boolean(done)} />
        </label>

        {!editing && (
          <div className="mt-repeat">
            <label className="mt-check">
              <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} disabled={Boolean(done)} />
              <span>
                <strong>매주 반복</strong>
                {repeat && (
                  <small>
                    매주 {dayTitle(v.date).split(' ').pop()}요일 · {md(lastWeek)}까지 {weeks}번
                  </small>
                )}
              </span>
            </label>
            {repeat && (
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} aria-label="반복 횟수" disabled={Boolean(done)}>
                {Array.from({ length: L.repeat - 1 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}주
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {!editing && chatRoomId && (
          <label className="mt-check">
            <input type="checkbox" checked={Boolean(notifyRoom)} onChange={(e) => setNotifyRoom(e.target.checked ? String(chatRoomId) : '')} disabled={Boolean(done)} />
            <span>
              <strong>이 방에 예약 카드 보내기</strong>
            </span>
          </label>
        )}
        {!editing && !chatRoomId && myChatRooms.length > 0 && (
          <label className="mt-field">
            <span>
              채팅방에 카드로 알리기 <small>선택</small>
            </span>
            <select value={notifyRoom} onChange={(e) => setNotifyRoom(e.target.value)} disabled={Boolean(done)}>
              <option value="">알리지 않음</option>
              {myChatRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  # {cleanName(r.name)}
                </option>
              ))}
            </select>
          </label>
        )}
        {google?.connected && (
          <label className="mt-check">
            <input type="checkbox" checked={toGoogle} onChange={(e) => setToGoogle(e.target.checked)} disabled={Boolean(done)} />
            <span>
              <strong>내 Google 캘린더에도 넣기</strong>
              <small>{google.canAdd ? '저장하면 바로 들어가요' : '저장한 뒤 Google 화면에서 추가'}</small>
            </span>
          </label>
        )}

        {error && <p className="form-error">{error}</p>}
        {done?.link && (
          <a className="mt-glink" href={done.link} target="_blank" rel="noopener noreferrer">
            Google 캘린더에 추가하기 ↗
          </a>
        )}
        <div className="mt-footer">
          {takenWeeks && (
            <button type="button" className="mt-secondary" onClick={() => submit(true)} disabled={busy}>
              겹치는 주는 빼고 예약
            </button>
          )}
          {!done && (
            <button type="button" className="mt-cancel" onClick={onClose}>
              취소
            </button>
          )}
          <button type="submit" className="mt-primary" disabled={busy}>
            {done ? '닫기' : busy ? '저장하는 중…' : editing ? '고치기' : '예약하기'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
