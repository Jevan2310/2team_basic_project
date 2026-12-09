import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { dayTitle } from '../calendar/dates.js';
import { useGoogleStatus, addGoogleEvent, googleTemplateUrl } from '../google/googleCalendar.js';
import { meetingApi, googleEventOf, roomLabel, lengthLabel } from './meetingStore.js';
import './meetings.css';

// 예약 자세히 보기: 누가 · 언제 · 어디 · 참석자 · 메모
//   예약한 사람·관리자: 고치기 / 취소 (매주 반복이면 "이 예약만" 또는 "이 예약부터 반복 모두")
//   초대받은 사람: 참석 빠지기
//   누구나: 내 Google 캘린더에 넣기 (연결했을 때)
// 취소·빠지기는 창 안에서 한 번 더 확인 (브라우저 확인 창은 쓰지 않음)
export default function BookingDetail({ booking: b, onClose, onEdit, onDone }) {
  const { token } = useAuth();
  const google = useGoogleStatus();
  const [ask, setAsk] = useState(null); // 'cancel' | 'leave'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gDone, setGDone] = useState(false);

  const run = async (fn, msg) => {
    setBusy(true);
    setError('');
    try {
      const res = await fn();
      onDone(typeof msg === 'function' ? msg(res) : msg);
    } catch (err) {
      setBusy(false);
      setError(err.message);
    }
  };

  const toGoogle = async () => {
    if (!google.canAdd) return window.open(googleTemplateUrl(googleEventOf(b)), '_blank', 'noopener');
    setBusy(true);
    try {
      await addGoogleEvent(token, googleEventOf(b));
      setGDone(true);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const role = b.mine ? '내 예약' : b.invited ? '초대받음' : null;
  return (
    <Dialog title="회의실 예약" onClose={onClose} className="mt-dialog mt-detail">
      <div className="mt-detail-body">
        <div className="mt-detail-title">
          {role && <span className={`mt-role ${b.mine ? 'mine' : 'invited'}`}>{role}</span>}
          {b.seriesId && <span className="mt-role repeat">매주 반복</span>}
          {b.past && <span className="mt-role past">끝난 회의</span>}
          <h3>{b.title}</h3>
        </div>
        <dl className="mt-facts">
          <dt>언제</dt>
          <dd>
            {dayTitle(b.date)} · {b.start}~{b.end} <small className="muted">({lengthLabel(b.start, b.end)})</small>
          </dd>
          <dt>어디</dt>
          <dd>{roomLabel(b.room)}</dd>
          <dt>예약</dt>
          <dd>
            {b.owner.nickname}
            {b.owner.department && <small className="muted"> · {b.owner.department}</small>}
          </dd>
          {b.attendees.length > 0 && (
            <>
              <dt>참석</dt>
              <dd className="mt-people">
                {b.attendees.map((p) => (
                  <span key={p.id} className="mt-person" title={p.department ?? ''}>
                    {p.nickname}
                  </span>
                ))}
              </dd>
            </>
          )}
          {b.memo && (
            <>
              <dt>메모</dt>
              <dd className="mt-memo">{b.memo}</dd>
            </>
          )}
        </dl>

        {error && <p className="form-error">{error}</p>}

        {ask === 'cancel' ? (
          <div className="mt-confirm">
            <p>{b.seriesId ? '어떻게 취소할까요? 초대한 사람에게 알림이 가요.' : '이 예약을 취소할까요? 초대한 사람에게 알림이 가요.'}</p>
            <div className="mt-footer">
              <button type="button" className="mt-cancel" onClick={() => setAsk(null)} disabled={busy}>
                그만두기
              </button>
              {b.seriesId && (
                <button type="button" className="mt-danger ghost" onClick={() => run(() => meetingApi.cancel(token, b.id, true), (r) => `반복 예약 ${r.cancelled}건을 취소했어요.`)} disabled={busy}>
                  이 예약부터 반복 모두
                </button>
              )}
              <button type="button" className="mt-danger" onClick={() => run(() => meetingApi.cancel(token, b.id), '예약을 취소했어요.')} disabled={busy}>
                {b.seriesId ? '이 예약만' : '예약 취소'}
              </button>
            </div>
          </div>
        ) : ask === 'leave' ? (
          <div className="mt-confirm">
            <p>이 회의에서 빠질까요? 예약한 {b.owner.nickname}님에게 알림이 가요.</p>
            <div className="mt-footer">
              <button type="button" className="mt-cancel" onClick={() => setAsk(null)} disabled={busy}>
                그만두기
              </button>
              <button type="button" className="mt-danger" onClick={() => run(() => meetingApi.leave(token, b.id), '참석에서 빠졌어요.')} disabled={busy}>
                참석 빠지기
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-footer mt-detail-actions">
            {google?.connected && !b.past && (
              <button type="button" className="mt-secondary" onClick={toGoogle} disabled={busy || gDone}>
                {gDone ? 'Google 캘린더에 넣었어요' : 'Google 캘린더에 넣기'}
              </button>
            )}
            <span className="mt-spacer" />
            {b.invited && !b.past && (
              <button type="button" className="mt-cancel" onClick={() => setAsk('leave')}>
                참석 빠지기
              </button>
            )}
            {b.canEdit && !b.past && (
              <>
                <button type="button" className="mt-cancel danger" onClick={() => setAsk('cancel')}>
                  예약 취소
                </button>
                <button type="button" className="mt-primary" onClick={onEdit}>
                  고치기
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
