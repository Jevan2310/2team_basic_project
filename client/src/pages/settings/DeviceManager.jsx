import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../auth/useAuth.js';
import { getTrust, clearTrust } from '../../auth/trustStore.js';
import Dialog from '../../components/common/Dialog.jsx';

// 설정 › 보안 › 기기 관리 (2026-12-18) — "로그인된 기기"와 "기억된 브라우저"(부팀장, 로그인 2차 인증)를 한 목록으로
// 한 줄 = 기기 · 브라우저 하나. 상태가 두 가지라 둘 다 보여 줌
//   로그인 중        지금 로그인돼 있음 (서버 login_logs). [로그아웃] → 그 화면은 바로 로그인 화면으로
//   2차 인증 건너뜀  로그인할 때 "이 브라우저 기억하기"를 체크함 (서버 trusted_browsers). 로그아웃해도 남음. [기억 해제] → 다음 로그인 때 다시 확인
// 같은 기기인지는 로그인 기록의 trustId (그 기억으로 들어왔거나 들어오면서 기억함)로 묶는다
// 잃어버린 기기: [로그아웃]할 때 "2차 인증 건너뛰기도 해제"가 기본으로 체크돼 있어 한 번에 정리
// 서버: GET · DELETE /api/auth/sessions(/:id), GET · DELETE /api/auth/trusted-browsers(/:id)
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

// 로그인 목록 + 기억 목록 → 기기 줄 [{ key, session, trust }]. 지금 브라우저 · 접속 중 · 최근 활동 순, 기억만 남은 것은 뒤에
function mergeDevices(sessions = [], trusts = []) {
  const used = new Set();
  const rows = sessions.map((s) => {
    let trust = trusts.find((t) => t.id === s.trustId) ?? null;
    if (!trust && s.current) trust = trusts.find((t) => t.current) ?? null; // 이 브라우저의 기억은 이 로그인과 같은 기기
    if (trust) used.add(trust.id);
    return { key: `s${s.id}`, session: s, trust };
  });
  for (const t of trusts) if (!used.has(t.id)) rows.push({ key: `t${t.id}`, session: null, trust: t });
  const rank = (r) => (r.session?.current || r.trust?.current ? 0 : r.session?.online ? 1 : r.session ? 2 : 3);
  return rows.sort((a, b) => rank(a) - rank(b));
}

export default function DeviceManager({ token, onChanged }) {
  const { user } = useAuth();
  const username = user?.username;
  const [data, setData] = useState(null); // { rows, policy: { idleDays, maxDays, max } }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(null); // { row, forget } 로그아웃 · { forgetOnly: row } 기억 해제 · { all: true, forget } 모두
  const myTrust = getTrust(username);

  const fetchInto = useCallback(
    (alive = () => true) =>
      Promise.all([
        api('/auth/sessions', { token }),
        api('/auth/trusted-browsers', { token, headers: myTrust ? { 'X-Trust-Token': myTrust } : undefined }).catch(() => null), // 표가 아직 없어도 로그인 목록은 보이게
      ])
        .then(([s, t]) => {
          if (!alive()) return;
          setData({ rows: mergeDevices(s.sessions, t?.browsers ?? []), policy: t ?? null });
        })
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

  const run = async (work) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      setNote(await work());
      setConfirm(null);
    } catch (err) {
      setError(err.message);
      setConfirm(null);
    } finally {
      await fetchInto();
      onChanged?.();
      setBusy(false);
    }
  };
  const forget = async (trust) => {
    await api(`/auth/trusted-browsers/${trust.id}`, { method: 'DELETE', token }).catch((err) => {
      if (err.status !== 404) throw err; // 이미 풀린 기억이면 그냥 넘어감
    });
    if (trust.current) clearTrust(username); // 이 브라우저의 기억표도 지움 → 다음 로그인부터 다시 확인
  };
  const label = (row) => row.session?.device || row.trust?.device || '알 수 없는 기기';

  const doConfirm = () => {
    if (confirm.forgetOnly) {
      const row = confirm.forgetOnly;
      return run(async () => {
        await forget(row.trust);
        return `${label(row)}의 2차 인증 건너뛰기를 해제했어요.`;
      });
    }
    if (confirm.row) {
      const { row } = confirm;
      return run(async () => {
        await api(`/auth/sessions/${row.session.id}`, { method: 'DELETE', token });
        if (confirm.forget && row.trust) await forget(row.trust);
        return `${label(row)}에서 로그아웃시켰어요.${confirm.forget && row.trust ? ' 2차 인증 건너뛰기도 해제했어요.' : ''}`;
      });
    }
    // 이 브라우저만 남기고 모두
    return run(async () => {
      const { ended } = await api('/auth/sessions', { method: 'DELETE', token });
      let forgotten = 0;
      if (confirm.forget) {
        for (const row of data.rows) {
          if (row.trust && !row.trust.current && !row.session?.current) {
            await forget(row.trust);
            forgotten += 1;
          }
        }
      }
      return `다른 곳 ${ended}개에서 로그아웃시켰어요.${forgotten ? ` 기억된 브라우저 ${forgotten}개도 해제했어요.` : ''}`;
    });
  };

  const rows = data?.rows ?? [];
  const others = rows.filter((r) => !(r.session?.current || r.trust?.current));
  const policy = data?.policy;
  return (
    <section className="profile-group security-group" aria-labelledby="pg-devices">
      <h2 id="pg-devices" className="profile-group-title">기기 관리</h2>
      <p className="settings-desc">
        내 계정이 쓰이는 기기 · 브라우저예요. 모르는 곳이 있으면 <strong>로그아웃</strong>시키고 비밀번호를 바꿔 주세요.
      </p>
      <p className="settings-desc settings-desc-sub">
        <span className="security-badge on">로그인 중</span> 지금 로그인돼 있어요.
        <br />
        <span className="security-badge trust">2차 인증 건너뜀</span> "이 브라우저 기억하기"를 체크해서, 로그인할 때 본인 확인을 건너뛰어요. 로그아웃해도 남아요.
        {policy && (
          <>
            <br />
            기억은 {policy.idleDays}일 동안 안 쓰면 풀리고, 계속 써도 {policy.maxDays}일이 지나면 다시 확인해요 (최대 {policy.max}개).
          </>
        )}
      </p>

      {!data && !error && <small className="muted">불러오는 중…</small>}
      {rows.map((row) => {
        const { session: s, trust: t } = row;
        const current = s?.current || t?.current;
        const ip = showIp(s?.ip || t?.ip);
        return (
          <div className="security-row" key={row.key}>
            <div>
              <strong>
                {label(row)}
                {current && <span className="security-badge here">이 브라우저</span>}
                {s && !current && s.online && <span className="security-badge live">지금 접속 중</span>}
              </strong>
              <span className="device-states">
                {s ? <span className="security-badge on">로그인 중</span> : <span className="security-badge">로그아웃됨</span>}
                {t && <span className="security-badge trust">2차 인증 건너뜀</span>}
              </span>
              <small className="muted">
                {s ? `${String(s.createdAt).slice(0, 16)} 로그인 · 마지막 활동 ${ago(s.lastSeenAt)}${s.keep ? ' · 로그인 유지' : ''}` : `마지막 사용 ${dateOnly(t.lastUsedAt)}`}
                {t ? ` · 기억 ${dateOnly(t.expiresAt)}까지` : ''}
                {ip ? ` · ${ip}` : ''}
              </small>
            </div>
            <div className="security-buttons">
              {s && !s.current && (
                <button type="button" className="secondary" onClick={() => setConfirm({ row, forget: Boolean(t) })} disabled={busy}>
                  로그아웃
                </button>
              )}
              {t && (!s || s.current) && (
                <button type="button" className="secondary" onClick={() => setConfirm({ forgetOnly: row })} disabled={busy}>
                  기억 해제
                </button>
              )}
            </div>
          </div>
        );
      })}

      {others.length > 1 && (
        <div className="security-buttons passkey-actions">
          <button type="button" className="secondary" onClick={() => setConfirm({ all: true, forget: true })} disabled={busy}>
            이 브라우저만 남기고 모두 로그아웃
          </button>
        </div>
      )}
      {note && <small className="muted" role="status">{note}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}

      {confirm && (
        <Dialog
          title={confirm.forgetOnly ? '2차 인증 건너뛰기 해제' : confirm.row ? '이 기기 로그아웃' : '다른 곳 모두 로그아웃'}
          onClose={() => !busy && setConfirm(null)}
        >
          {confirm.forgetOnly && (
            <p>
              <strong>{label(confirm.forgetOnly)}</strong>에서 다음에 로그인할 때 다시 본인 확인(이메일 · OTP · 패스키)을 해요.
              {confirm.forgetOnly.session ? ' 지금 로그인은 그대로예요.' : ''}
            </p>
          )}
          {confirm.row && (
            <p>
              <strong>{label(confirm.row)}</strong>
              {showIp(confirm.row.session.ip) ? ` (${showIp(confirm.row.session.ip)})` : ''}에서 로그아웃시킬까요? 그 화면은 바로 로그인 화면으로 가요.
            </p>
          )}
          {confirm.all && (
            <p>
              이 브라우저를 뺀 <strong>{others.length}곳</strong>을 정리할까요? 로그인 중인 곳은 바로 로그인 화면으로 가요.
            </p>
          )}
          {(confirm.all || confirm.row?.trust) && (
            <label className="device-forget">
              <input type="checkbox" checked={confirm.forget} onChange={(e) => setConfirm((c) => ({ ...c, forget: e.target.checked }))} />
              <span>
                2차 인증 건너뛰기도 해제 <small className="muted">(잃어버린 기기라면 꼭)</small>
              </span>
            </label>
          )}
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)} disabled={busy}>
              취소
            </button>
            <button type="button" className="danger-fill" onClick={doConfirm} disabled={busy}>
              {busy ? '처리하는 중…' : confirm.forgetOnly ? '해제' : '로그아웃'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
