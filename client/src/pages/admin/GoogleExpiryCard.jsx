import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 관리자 페이지 '계정' 탭의 "구글 연결 유지기간" (관리자 이상, 2026-12-17)
// 일수를 직접 적거나 무제한. 저장하면 바로 끊기는 사람이 있을 때만 몇 명인지 보여 주고 한 번 더 확인
// 서버: GET · PUT /api/admin/google-expiry, GET …/preview?days=
const MAX_DAYS = 3650;

export default function GoogleExpiryCard() {
  const { token } = useAuth();
  const [saved, setSaved] = useState(null); // { days: 숫자 | null(무제한), connected }
  const [limited, setLimited] = useState(false);
  const [text, setText] = useState('');
  const [confirm, setConfirm] = useState(null); // { days, expiring, docs }
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { text, bad }

  useEffect(() => {
    let alive = true;
    api('/admin/google-expiry', { token })
      .then((s) => {
        if (!alive) return;
        setSaved(s);
        setLimited(s.days !== null);
        setText(s.days === null ? '' : String(s.days));
      })
      .catch((e) => alive && setNote({ text: e.message, bad: true }));
    return () => {
      alive = false;
    };
  }, [token]);

  const typed = /^\d{1,4}$/.test(text.trim()) ? Number(text) : NaN;
  const valid = !limited || (typed >= 1 && typed <= MAX_DAYS);
  const days = limited ? typed : null;
  const changed = saved && days !== saved.days;

  const save = async (value) => {
    setBusy(true);
    try {
      const { expired } = await api('/admin/google-expiry', { method: 'PUT', token, body: { days: value } });
      setSaved((s) => ({ days: value, connected: s.connected - expired }));
      setNote({ text: `유지기간을 ${value === null ? '무제한으로' : `${value}일로`} 저장했어요.${expired ? ` ${expired}명의 연결이 끊겼어요.` : ''}` });
    } catch (e) {
      setNote({ text: e.message, bad: true });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!changed || !valid || busy) return;
    setNote(null);
    if (days === null) return save(null);
    setBusy(true);
    try {
      const p = await api(`/admin/google-expiry/preview?days=${days}`, { token });
      if (p.expiring > 0) {
        setConfirm({ days, ...p });
        setBusy(false);
      } else await save(days);
    } catch (err) {
      setNote({ text: err.message, bad: true });
      setBusy(false);
    }
  };

  return (
    <section className="admin-section" aria-labelledby="admin-google-expiry">
      <h2 id="admin-google-expiry">
        구글 연결 유지기간 {saved && <small className="muted">지금 연결 {saved.connected}명</small>}
      </h2>
      <p className="muted gexp-desc">
        구글 계정을 연결한 날부터 사람마다 따로 세요. 기간이 지나면 연결이 끊기고 본인에게 알림이 가요.
        <br />
        구글 쪽 사정(권한 취소 · 오래 안 씀)으로 더 일찍 끊길 수도 있어요.
      </p>
      {saved && (
        <form className="gexp-form" onSubmit={submit}>
          <label>
            <input type="radio" name="gexp" checked={!limited} onChange={() => setLimited(false)} /> 무제한
          </label>
          <label>
            <input type="radio" name="gexp" checked={limited} onChange={() => setLimited(true)} /> 기간 정하기
          </label>
          {limited && (
            <label>
              <input type="number" min={1} max={MAX_DAYS} step={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="예) 45" aria-label="유지기간 (일)" /> 일
            </label>
          )}
          <button type="submit" className="admin-btn primary" disabled={!changed || !valid || busy}>
            저장
          </button>
        </form>
      )}
      {limited && text && !valid && <p className="form-error" role="alert">1~{MAX_DAYS}일 사이의 숫자로 적어 주세요.</p>}
      {note && (
        <p className={note.bad ? 'form-error' : 'muted'} role="status">
          {note.text}
        </p>
      )}

      {confirm && (
        <Dialog title="유지기간 바꾸기" className="admin-dialog" onClose={() => !busy && setConfirm(null)}>
          <p>
            {confirm.days}일로 바꾸면 <strong>{confirm.expiring}명의 구글 연결이 지금 바로 끊겨요.</strong>
          </p>
          <p className="muted">
            <small>
              끊긴 사람에게는 알림이 가고, 다시 연결하면 그날부터 새로 세요.
              {confirm.docs > 0 && (
                <>
                  <br />이 사람들이 만든 구글 문서 {confirm.docs}개는 다시 연결할 때까지 팀원도 열지 못할 수 있어요.
                </>
              )}
            </small>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)} disabled={busy} autoFocus>취소</button>
            <button type="button" className="primary" onClick={() => save(confirm.days)} disabled={busy}>
              {busy ? '저장 중…' : '바꾸기'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
