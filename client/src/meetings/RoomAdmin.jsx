import { useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { meetingApi } from './meetingStore.js';

// 회의실 관리 (관리자만 — 서버가 최종 확인)
// 한 줄 = 회의실 하나: 이름 · 위치 · 인원 · 장비를 바로 고쳐 "저장", 예약 받기 켜고 끄기(잠시 닫기), 지우기
// 지우기는 앞으로 예약이 없을 때만 (있으면 서버가 안내 → 잠시 닫기를 쓰게)
const blank = { name: '', location: '', capacity: 6, equipment: '', open: true };
const pickRoom = (r) => ({ name: r.name, location: r.location, capacity: r.capacity, equipment: r.equipment, open: r.open });
// 고친 게 있는지 (예약 받기 켜고 끄기는 바로 저장하니 빼고 비교)
const same = (a, b) => JSON.stringify({ ...pickRoom(a), open: null }) === JSON.stringify({ ...pickRoom(b), open: null });

export default function RoomAdmin({ rooms, onClose, toast }) {
  const { token } = useAuth();
  const [drafts, setDrafts] = useState({}); // id → 고치는 중인 값
  const [adding, setAdding] = useState(null);
  const [asking, setAsking] = useState(null); // 지울지 묻는 회의실 id
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn, msg) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      toast(msg);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const draftOf = (r) => drafts[r.id] ?? pickRoom(r);
  const edit = (id, key, val) => setDrafts((p) => ({ ...p, [id]: { ...draftOf(rooms.find((r) => r.id === id)), [key]: val } }));
  const drop = (id) =>
    setDrafts((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });

  const fields = (v, on) => (
    <>
      <input className="mt-ra-name" value={v.name} onChange={(e) => on('name', e.target.value)} maxLength={30} placeholder="이름" aria-label="회의실 이름" />
      <input className="mt-ra-loc" value={v.location} onChange={(e) => on('location', e.target.value)} maxLength={40} placeholder="위치 (예: 3층)" aria-label="위치" />
      <label className="mt-ra-cap">
        <input type="number" min={1} max={200} value={v.capacity} onChange={(e) => on('capacity', Number(e.target.value))} aria-label="인원" />명
      </label>
      <input className="mt-ra-eq" value={v.equipment} onChange={(e) => on('equipment', e.target.value)} maxLength={40} placeholder="장비 (예: TV · 화이트보드)" aria-label="장비" />
    </>
  );

  return (
    <Dialog title="회의실 관리" onClose={onClose} wide className="mt-dialog">
      <div className="mt-ra">
        <p className="muted mt-ra-help">닫은 회의실은 새 예약만 막고, 이미 있는 예약은 그대로예요. 지우기는 앞으로 예약이 없을 때만 돼요.</p>
        <ul className="mt-ra-list">
          {rooms.map((r) => {
            const v = draftOf(r);
            const dirty = !same(v, r);
            return (
              <li key={r.id} className={r.open ? '' : 'closed'}>
                <div className="mt-ra-fields">{fields(v, (k, val) => edit(r.id, k, val))}</div>
                <div className="mt-ra-actions">
                  <label className="mt-switch" title={r.open ? '예약 받는 중' : '잠시 닫음'}>
                    <input
                      type="checkbox"
                      checked={r.open}
                      disabled={busy}
                      onChange={(e) => run(() => meetingApi.updateRoom(token, r.id, { ...pickRoom(r), open: e.target.checked }), e.target.checked ? `${r.name} 예약을 다시 받아요.` : `${r.name}을(를) 잠시 닫았어요.`)}
                    />
                    <span>{r.open ? '예약 받기' : '잠시 닫음'}</span>
                  </label>
                  {dirty && (
                    <>
                      <button type="button" className="mt-cancel" onClick={() => drop(r.id)} disabled={busy}>
                        되돌리기
                      </button>
                      <button type="button" className="mt-primary small" onClick={async () => (await run(() => meetingApi.updateRoom(token, r.id, { ...v, open: r.open }), `${v.name} 정보를 고쳤어요.`)) && drop(r.id)} disabled={busy}>
                        저장
                      </button>
                    </>
                  )}
                  {!dirty &&
                    (asking === r.id ? (
                      <>
                        <button type="button" className="mt-cancel" onClick={() => setAsking(null)} disabled={busy}>
                          그만두기
                        </button>
                        <button type="button" className="mt-danger small" onClick={async () => (await run(() => meetingApi.removeRoom(token, r.id), `${r.name}을(를) 지웠어요.`)) && setAsking(null)} disabled={busy}>
                          지우기
                        </button>
                      </>
                    ) : (
                      <button type="button" className="mt-cancel danger" onClick={() => setAsking(r.id)} disabled={busy}>
                        지우기
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
        {adding ? (
          <div className="mt-ra-new">
            <div className="mt-ra-fields">{fields(adding, (k, val) => setAdding((p) => ({ ...p, [k]: val })))}</div>
            <div className="mt-ra-actions">
              <button type="button" className="mt-cancel" onClick={() => setAdding(null)} disabled={busy}>
                취소
              </button>
              <button type="button" className="mt-primary small" onClick={async () => (await run(() => meetingApi.addRoom(token, adding), `${adding.name.trim()}을(를) 추가했어요.`)) && setAdding(null)} disabled={busy || !adding.name.trim()}>
                추가
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="mt-ra-add" onClick={() => setAdding(blank)}>
            ＋ 회의실 추가
          </button>
        )}
        {error && <p className="form-error">{error}</p>}
      </div>
    </Dialog>
  );
}
