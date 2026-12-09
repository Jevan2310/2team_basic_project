import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useDemo } from './demoData.js';
import { SLASH_COMMANDS, emptyValues, checkValues, googleEventFrom } from './cards.js';
import { useAuth } from '../auth/useAuth.js';
import { useGoogleStatus, addGoogleEvent, googleTemplateUrl } from '../google/googleCalendar.js';

// 업무 카드 만들기 창 (초안): 휴가 신청 · 주간보고 (회의실 예약은 meetings/BookingDialog, 공지는 notices/NoticeEditor)
// 채팅방 안("/" 명령)에서 열면 그 방으로 카드를 보내고,
// 업무 메뉴에서 열면 rooms 를 받아 "어느 방에 알릴지" 고를 수 있다 (안 골라도 됨)
// onSubmit(values, roomId) → { ok, message }
export default function CardComposer({ kind, initial, rooms, onSubmit, onClose }) {
  const demo = useDemo();
  const [v, setV] = useState(() => emptyValues(kind, initial));
  const [roomId, setRoomId] = useState(rooms?.[0]?.id ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // 구글 캘린더를 연결했으면 휴가를 내 구글 캘린더에도 넣을 수 있다 (사람이 체크할 때만)
  //   구글 계정 연결(oauth) → 서버가 바로 추가 / 주소 연결(ical, 보기만) → 저장 뒤 "Google 캘린더에 추가" 링크
  const { token } = useAuth();
  const google = useGoogleStatus();
  const canGoogle = Boolean(google?.connected) && kind === 'vacation';
  const direct = Boolean(google?.canAdd);
  const [toGoogle, setToGoogle] = useState(false);
  const [sent, setSent] = useState(false); // 저장은 끝남 → 버튼을 "닫기"로 (구글에만 실패했거나, 추가 링크를 보여 줄 때)
  const [addLink, setAddLink] = useState(null);
  const meta = SLASH_COMMANDS.find((c) => c.id === kind);
  const set = (key) => (e) => setV((prev) => ({ ...prev, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const problem = checkValues(kind, v);
    if (problem) return setError(problem);
    setBusy(true);
    const result = await onSubmit(v, rooms ? Number(roomId) || null : undefined);
    if (!result.ok) {
      setBusy(false);
      return setError(result.message);
    }
    if (canGoogle && toGoogle && !direct) {
      setBusy(false);
      setSent(true);
      setAddLink(googleTemplateUrl(googleEventFrom(kind, v)));
      return;
    }
    if (canGoogle && toGoogle) {
      try {
        await addGoogleEvent(token, googleEventFrom(kind, v));
      } catch (err) {
        setBusy(false);
        setSent(true);
        return setError(`저장은 됐지만 구글 캘린더에는 넣지 못했어요: ${err.message}`);
      }
    }
    setBusy(false);
    onClose();
  };

  return (
    <Dialog title={meta.label} onClose={onClose} wide>
      <form className="dialog-form composer" onSubmit={submit}>
        {kind === 'vacation' && (
          <>
            <label>
              종류
              <select value={v.type} onChange={set('type')}>
                {['연차', '오전 반차', '오후 반차', '병가', '경조사'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <div className="composer-row">
              <label>
                시작
                <input type="date" value={v.from} onChange={set('from')} />
              </label>
              <label>
                끝
                <input type="date" value={v.to} onChange={set('to')} />
              </label>
            </div>
            <label>
              사유 <small>(선택)</small>
              <input value={v.reason} onChange={set('reason')} maxLength={60} placeholder="개인 사유" />
            </label>
            <label>
              업무 대행 <small>(선택)</small>
              <input value={v.proxy} onChange={set('proxy')} maxLength={20} />
            </label>
            {demo && (
              <p className="muted composer-hint">
                남은 연차 {demo.state.leave.total - demo.state.leave.used}일 <span className="tt-proto">시연</span> · 내 팀장에게 휴가신청서로 바로 상신돼요 (결재선을 바꾸려면 결재 화면에서 기안)
              </p>
            )}
          </>
        )}

        {kind === 'report' && (
          <>
            <label>
              이번 주 한 일
              <textarea value={v.done} onChange={set('done')} rows={3} maxLength={200} autoFocus />
            </label>
            <label>
              다음 주 할 일
              <textarea value={v.next} onChange={set('next')} rows={3} maxLength={200} />
            </label>
            <label>
              이슈·도움 필요 <small>(선택)</small>
              <input value={v.issue} onChange={set('issue')} maxLength={120} />
            </label>
          </>
        )}

        {kind === 'notice' && (
          <>
            <label>
              제목
              <input value={v.title} onChange={set('title')} maxLength={50} autoFocus />
            </label>
            <label>
              내용
              <textarea value={v.body} onChange={set('body')} rows={4} maxLength={300} />
            </label>
            <label className="composer-check">
              <input type="checkbox" checked={v.must} onChange={set('must')} /> 필독 (읽음 확인)
            </label>
          </>
        )}

        {rooms && (
          <label>
            채팅방에 카드로 알리기
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">알리지 않음</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  # {r.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {canGoogle && (
          <label className="composer-check google">
            <input type="checkbox" checked={toGoogle} onChange={(e) => setToGoogle(e.target.checked)} disabled={sent} /> 내 Google 캘린더에도 추가
            {direct ? google.email && <small className="muted"> ({google.email})</small> : <small className="muted"> (저장 뒤 추가 링크를 눌러 구글에서 저장)</small>}
          </label>
        )}
        {addLink && (
          <p className="tt-gadd">
            <span>
              저장했어요. 아래 링크를 누르면 내용이 채워진 구글 캘린더가 열려요. 거기서 <strong>저장</strong>을 눌러 주세요.
            </span>
            <a className="tt-gadd-link" href={addLink} target="_blank" rel="noreferrer">
              Google 캘린더에 추가 ↗
            </a>
          </p>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="dialog-buttons">
          {sent ? (
            <button type="button" className="primary" onClick={onClose}>닫기</button>
          ) : (
            <>
              <button type="button" onClick={onClose}>취소</button>
              <button type="submit" className="primary" disabled={busy}>
                {rooms ? (roomId ? '저장하고 알리기' : '저장') : '보내기'}
              </button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}
