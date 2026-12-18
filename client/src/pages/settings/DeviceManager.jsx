import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../auth/useAuth.js';
import { getTrust } from '../../auth/trustStore.js';
import Dialog from '../../components/common/Dialog.jsx';

// 설정 › 보안 › 기기 관리 (2026-12-18, 종환님 결정) — 한 계정은 PC 1대 · 모바일 1대
//   칸 두 개: 인증된 PC · 인증된 모바일. 칸마다 그 기기의 로그인 상태 · 인증(2차 인증을 다시 안 물어봄) 여부
//   - 같은 종류의 다른 기기에서 로그인하면 새 기기가 그 칸을 차지 (예전 기기는 로그아웃 · 인증 풀림) — 서버 session · trust
//   - 인증은 기간 없이 유지, 기기가 바뀌면 다시 2차 인증 (본인 확인 수단을 등록한 사람만)
//   - [원격 로그아웃]: 다른 칸의 기기를 바로 로그인 화면으로 (인증은 남음 → 그 기기로 다시 로그인할 때 2차 인증은 안 물어봄)
//     잃어버렸으면 비밀번호를 바꿔 주세요 → 인증된 기기가 모두 풀림
// 서버: GET · DELETE /api/auth/sessions(/:id), GET /api/auth/trusted-browsers (kind: pc · mobile)
const KINDS = [
  { kind: 'pc', title: '인증된 PC', empty: '아직 없어요. PC에서 로그인하면 여기에 보여요.' },
  { kind: 'mobile', title: '인증된 모바일', empty: '아직 없어요. 휴대폰 · 태블릿에서 로그인하면 여기에 보여요.' },
];
const MINUTE = 60_000;
function ago(at) {
  if (!at) return '';
  const t = new Date(`${String(at).replace(' ', 'T')}+09:00`).getTime();
  if (!Number.isFinite(t)) return String(at).slice(0, 16);
  const diff = Date.now() - t;
  if (diff < 5 * MINUTE) return '방금';
  if (diff < 60 * MINUTE) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < 24 * 60 * MINUTE) return `${Math.floor(diff / (60 * MINUTE))}시간 전`;
  return String(at).slice(0, 10);
}
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
const showIp = (ip) => (ip && ip !== 'local' && ip !== '::1' && ip !== '127.0.0.1' ? ip : '');

// 종류마다 { session: 지금 로그인(있으면), trust: 인증(있으면) } — 서버가 종류마다 하나만 남기지만, 혹시 여러 개면 지금 것 · 최근 것
function slotOf(kind, sessions, trusts) {
  const ss = sessions.filter((s) => s.kind === kind);
  const session = ss.find((s) => s.current) ?? ss[0] ?? null;
  const ts = trusts.filter((t) => t.kind === kind);
  const trust = ts.find((t) => t.id === session?.trustId) ?? ts.find((t) => t.current) ?? ts[0] ?? null;
  return { session, trust };
}

export default function DeviceManager({ token, onChanged }) {
  const { user } = useAuth();
  const myTrust = getTrust(user?.username);
  const [data, setData] = useState(null); // { sessions, trusts }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(null); // 원격 로그아웃할 { kind, session, label }

  const fetchInto = useCallback(
    (alive = () => true) =>
      Promise.all([
        api('/auth/sessions', { token }),
        api('/auth/trusted-browsers', { token, headers: myTrust ? { 'X-Trust-Token': myTrust } : undefined }).catch(() => null),
      ])
        .then(([s, t]) => alive() && setData({ sessions: s.sessions, trusts: t?.browsers ?? [] }))
        .catch((err) => alive() && setError(err.message)),
    [token, myTrust],
  );
  useEffect(() => {
    let alive = true;
    fetchInto(() => alive);
    return () => {
      alive = false;
    };
  }, [fetchInto]);

  const logoutRemote = async () => {
    const target = confirm;
    setBusy(true);
    setError('');
    setNote('');
    try {
      await api(`/auth/sessions/${target.session.id}`, { method: 'DELETE', token });
      setNote(`${target.label}에서 로그아웃시켰어요.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirm(null);
      await fetchInto();
      onChanged?.();
      setBusy(false);
    }
  };

  return (
    <section className="profile-group security-group" aria-labelledby="pg-devices">
      <h2 id="pg-devices" className="profile-group-title">기기 관리</h2>
      <p className="settings-desc">
        한 계정은 <strong>PC 1대 · 모바일 1대</strong>까지 로그인할 수 있어요.
        <br />
        다른 PC(또는 모바일)에서 로그인하면 새 기기가 그 자리를 차지하고, 예전 기기는 로그아웃돼요.
      </p>
      <p className="settings-desc settings-desc-sub">
        본인 확인 수단(이메일 · OTP · 패스키)이 있으면 새 기기에서 한 번 확인하고, 그 뒤로는 그 기기에서 묻지 않아요.
        <br />
        기기를 잃어버렸으면 원격 로그아웃하고 비밀번호를 바꿔 주세요. 비밀번호를 바꾸면 모든 기기의 인증이 풀려요.
      </p>

      {!data && !error && <small className="muted">불러오는 중…</small>}
      {data &&
        KINDS.map(({ kind, title, empty }) => {
          const { session: s, trust: t } = slotOf(kind, data.sessions, data.trusts);
          const current = s?.current || t?.current;
          const label = s?.device || t?.device || '알 수 없는 기기';
          const ip = showIp(s?.ip || t?.ip);
          return (
            <div className="device-slot" key={kind}>
              <div className="device-slot-title">{title}</div>
              {!s && !t ? (
                <small className="muted">{empty}</small>
              ) : (
                <div className="security-row">
                  <div>
                    <strong>
                      {label}
                      {current && <span className="security-badge here">이 기기</span>}
                      {s && !current && s.online && <span className="security-badge live">지금 접속 중</span>}
                    </strong>
                    <span className="device-states">
                      {s ? <span className="security-badge on">로그인 중</span> : <span className="security-badge">로그아웃됨</span>}
                      {t && <span className="security-badge trust">인증됨</span>}
                    </span>
                    <small className="muted">
                      {s ? `${String(s.createdAt).slice(0, 16)} 로그인 · 마지막 활동 ${ago(s.lastSeenAt)}${s.keep ? ' · 로그인 유지' : ''}` : `마지막 사용 ${dateOnly(t.lastUsedAt)}`}
                      {t ? ` · ${dateOnly(t.createdAt)} 인증` : ''}
                      {ip ? ` · ${ip}` : ''}
                    </small>
                  </div>
                  {s && !s.current && (
                    <div className="security-buttons">
                      <button type="button" className="secondary" onClick={() => setConfirm({ kind, session: s, label })} disabled={busy}>
                        원격 로그아웃
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      {note && <small className="muted" role="status">{note}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}

      {confirm && (
        <Dialog title="원격 로그아웃" onClose={() => !busy && setConfirm(null)}>
          <p>
            <strong>{confirm.label}</strong>
            {showIp(confirm.session.ip) ? ` (${showIp(confirm.session.ip)})` : ''}에서 로그아웃시킬까요? 그 화면은 바로 로그인 화면으로 가요.
          </p>
          <p className="muted">인증은 남아서, 그 기기로 다시 로그인할 때 본인 확인은 묻지 않아요. 잃어버린 기기라면 비밀번호도 바꿔 주세요.</p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)} disabled={busy}>
              취소
            </button>
            <button type="button" className="danger-fill" onClick={logoutRemote} disabled={busy}>
              {busy ? '로그아웃하는 중…' : '원격 로그아웃'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
