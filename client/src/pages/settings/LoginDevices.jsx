import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 설정 › 보안 › 로그인된 기기 (2026-12-18, 중복 로그인 허용)
// 지금 내 계정으로 로그인돼 있는 기기 · 브라우저 목록. 모르는 곳이 있으면 여기서 바로 로그아웃시킨다
//   - 한 줄 = 로그인 한 번 (서버 login_logs). 로그아웃했거나 기간(보통 7일, 로그인 유지 30일)이 지난 것은 안 나옴
//   - "이 브라우저": 지금 보고 있는 곳 (여기서는 못 끊음 — 로그아웃 버튼으로)
//   - "지금 접속 중": 그 곳의 화면이 지금 열려 있음 (실시간 연결)
//   - [로그아웃]: 그 곳은 바로 로그인 화면으로 가고 "다른 기기에서 이 로그인을 끝냈어요" 안내
//   - 기억된 브라우저(2차 인증 건너뛰기)는 따로 — 로그아웃시켜도 기억은 남으니, 잃어버린 기기면 아래 "기억된 브라우저"에서도 해제
// 서버: GET · DELETE /api/auth/sessions (auth.routes.js)
const MINUTE = 60_000;
function ago(at) {
  if (!at) return '';
  const t = new Date(`${String(at).replace(' ', 'T')}+09:00`).getTime();
  const diff = Date.now() - t;
  if (!Number.isFinite(t)) return String(at).slice(0, 16);
  if (diff < 5 * MINUTE) return '방금';
  if (diff < 60 * MINUTE) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < 24 * 60 * MINUTE) return `${Math.floor(diff / (60 * MINUTE))}시간 전`;
  return String(at).slice(0, 10);
}

// onChanged: 보안 목록 오른쪽 요약(○곳)도 바로 맞추게 (SecuritySettings)
export default function LoginDevices({ token, onChanged }) {
  const [sessions, setSessions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(null); // { one: 세션 } | { all: true }

  const fetchInto = useCallback(
    (alive = () => true) =>
      api('/auth/sessions', { token })
        .then((d) => alive() && setSessions(d.sessions))
        .catch((err) => alive() && setError(err.message)),
    [token],
  );
  useEffect(() => {
    let alive = true;
    fetchInto(() => alive);
    return () => {
      alive = false;
    };
  }, [fetchInto]);

  const end = async () => {
    const target = confirm;
    setBusy(true);
    setError('');
    setNote('');
    try {
      if (target.one) {
        await api(`/auth/sessions/${target.one.id}`, { method: 'DELETE', token });
        setNote(`${target.one.device || '그 기기'}에서 로그아웃시켰어요.`);
      } else {
        const { ended } = await api('/auth/sessions', { method: 'DELETE', token });
        setNote(ended ? `다른 곳 ${ended}개에서 로그아웃시켰어요.` : '다른 곳은 로그인돼 있지 않아요.');
      }
      setConfirm(null);
      await fetchInto();
      onChanged?.();
    } catch (err) {
      setError(err.message);
      setConfirm(null);
      await fetchInto();
    } finally {
      setBusy(false);
    }
  };

  const others = (sessions ?? []).filter((s) => !s.current);
  return (
    <section className="profile-group security-group" aria-labelledby="pg-devices">
      <h2 id="pg-devices" className="profile-group-title">로그인된 기기</h2>
      <p className="settings-desc">
        지금 내 계정으로 로그인돼 있는 기기 · 브라우저예요.
        <br />
        모르는 곳이 있으면 <strong>로그아웃</strong>시키고 비밀번호를 바꿔 주세요.
      </p>

      {!sessions && !error && <small className="muted">불러오는 중…</small>}
      {(sessions ?? []).map((s) => (
        <div className="security-row" key={s.id}>
          <div>
            <strong>
              {s.device || '알 수 없는 기기'}
              {s.current && <span className="security-badge on">이 브라우저</span>}
              {!s.current && s.online && <span className="security-badge live">지금 접속 중</span>}
            </strong>
            <small className="muted">
              {String(s.createdAt).slice(0, 16)} 로그인 · 마지막 활동 {ago(s.lastSeenAt)}
              {s.keep ? ' · 로그인 유지' : ''}
              {s.ip && s.ip !== 'local' ? ` · ${s.ip}` : ''}
            </small>
          </div>
          {!s.current && (
            <div className="security-buttons">
              <button type="button" className="secondary" onClick={() => setConfirm({ one: s })} disabled={busy}>
                로그아웃
              </button>
            </div>
          )}
        </div>
      ))}

      {others.length > 1 && (
        <div className="security-buttons passkey-actions">
          <button type="button" className="secondary" onClick={() => setConfirm({ all: true })} disabled={busy}>
            이 브라우저만 남기고 모두 로그아웃
          </button>
        </div>
      )}
      {note && <small className="muted" role="status">{note}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}

      {confirm && (
        <Dialog title={confirm.one ? '이 기기 로그아웃' : '다른 곳 모두 로그아웃'} onClose={() => !busy && setConfirm(null)}>
          <p>
            {confirm.one ? (
              <>
                <strong>{confirm.one.device || '알 수 없는 기기'}</strong>
                {confirm.one.ip && confirm.one.ip !== 'local' ? ` (${confirm.one.ip})` : ''}에서 로그아웃시킬까요?
              </>
            ) : (
              <>
                이 브라우저를 뺀 <strong>{others.length}곳</strong>에서 모두 로그아웃시킬까요?
              </>
            )}
          </p>
          <p className="muted">그 곳의 화면은 바로 로그인 화면으로 가요. 다시 로그인하면 쓸 수 있어요.</p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)} disabled={busy}>
              취소
            </button>
            <button type="button" className="danger-fill" onClick={end} disabled={busy}>
              {busy ? '로그아웃하는 중…' : '로그아웃'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
