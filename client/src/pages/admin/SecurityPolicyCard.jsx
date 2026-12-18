import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 관리자 페이지 '정책' 탭의 "보안 등록 필수" (최종 관리자, 2026-12-18)
//   켜면 보안 서약 + 본인 확인 수단(인증 메일 · OTP · 이 주소의 패스키) 하나 이상이 없는 사람은 설정 › 보안만 쓸 수 있음
//   원래 권한은 그대로 — 등록하면 바로 돌아옴. 켜기 전에 막히는 사람 수를 보여 주고 한 번 더 확인
// 서버: GET · PUT /api/admin/security-policy
export default function SecurityPolicyCard() {
  const { token } = useAuth();
  const [s, setS] = useState(null); // { required, total, ready, unready, meReady }
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { text, bad }

  const load = () =>
    api('/admin/security-policy', { token })
      .then(setS)
      .catch((e) => setNote({ text: e.message, bad: true }));
  useEffect(() => {
    let alive = true;
    api('/admin/security-policy', { token })
      .then((v) => alive && setS(v))
      .catch((e) => alive && setNote({ text: e.message, bad: true }));
    return () => {
      alive = false;
    };
  }, [token]);

  const save = async (required) => {
    setBusy(true);
    setNote(null);
    try {
      await api('/admin/security-policy', { method: 'PUT', body: { required }, token });
      setConfirm(false);
      setNote({ text: required ? '켰어요. 등록 안 한 사람은 다음 동작부터 설정 › 보안으로 가요.' : '껐어요. 모두 원래대로 쓸 수 있어요.' });
      await load();
    } catch (e) {
      setNote({ text: e.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="adm-card security-policy-card" aria-labelledby="sec-policy-title">
      <div className="security-policy-head">
        <div>
          <h3 id="sec-policy-title">보안 등록 필수</h3>
          <p className="muted">
            켜면 <strong>보안 서약</strong>에 동의하고 <strong>이메일 인증 · OTP · 패스키 중 하나</strong>를 등록하지 않은 사람은 설정 › 보안만 쓸 수 있어요. 원래 권한은 그대로 두었다가, 등록하면 바로 돌아와요.
          </p>
        </div>
        {s && (
          <button
            type="button"
            className={`security-switch ${s.required ? 'on' : ''}`}
            role="switch"
            aria-checked={s.required}
            aria-label="보안 등록 필수"
            disabled={busy}
            onClick={() => (s.required ? save(false) : setConfirm(true))}
          >
            <span className="security-switch-knob" />
          </button>
        )}
      </div>
      {s && (
        <p className="security-policy-stat">
          {s.required ? '켜짐' : '꺼짐'} · 사용자 {s.total}명 중 등록 완료 <strong>{s.ready}명</strong>
          {s.unready > 0 && <> · 미완료 <strong className="bad">{s.unready}명</strong></>}
        </p>
      )}
      {note && <small className={note.bad ? 'field-error' : 'muted'} role="status">{note.text}</small>}

      {confirm && s && (
        <Dialog title="보안 등록 필수 켜기" onClose={() => setConfirm(false)}>
          <p>
            지금 켜면 <strong>{s.unready}명</strong>이 설정 › 보안만 쓸 수 있게 돼요. (봇 제외)
          </p>
          {!s.meReady && <p className="field-error">나도 아직 등록하지 않아서, 켜면 나도 설정 › 보안으로 가요. 등록하면 바로 풀려요.</p>}
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(false)}>취소</button>
            <button type="button" className="primary" onClick={() => save(true)} disabled={busy}>켜기</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
