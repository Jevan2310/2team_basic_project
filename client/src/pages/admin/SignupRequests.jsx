import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

// 관리자 › 사용자 탭 위쪽 '가입 요청' (2026-12-18 포너)
//   회사 코드만 알면 누구나 바로 들어오던 것 → 가입은 요청으로 쌓이고, 여기서 최종 관리자가 승인해야 계정이 생긴다
//   보기: 관리자 이상 (누가 기다리는지 알고 최종 관리자에게 말해 줄 수 있게) / 승인 · 거절: 최종 관리자만 (서버도 403 으로 막음)
//   승인 → 계정이 생기고 부서 없음 → '신규 입사자 안내' 방으로 (부서는 조직 탭에서) / 거절 → 요청만 지움 (같은 아이디로 다시 요청 가능)
//   서버: GET /api/admin/signup-requests, POST …/:id/approve · …/:id/reject (admin.routes.js · signupRequest.service.js)
//   목록은 요청이 생기거나 처리될 때 서버가 보내는 'admin:signups' 로 바로 다시 불러온다 (다른 관리자가 처리해도 맞춰짐)
// onApproved: 승인하면 아래 사용자 목록도 다시 불러오게
const when = (at) => (at ? `${at.slice(5, 7)}/${at.slice(8, 10)} ${at.slice(11, 16)}` : '');
const ipText = (ip) => (ip === 'local' || !ip ? '' : ip);

export default function SignupRequests({ onApproved }) {
  const { token } = useAuth();
  const [data, setData] = useState(null); // { requests, canDecide }
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(null); // { id, action: 'approve' | 'reject' } — 누른 줄 아래에 한 번 더 묻기
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(''); // 방금 처리한 결과 한 줄 (스크린 리더에도 읽힘)

  const load = useCallback(
    () =>
      api('/admin/signup-requests', { token })
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [token],
  );
  useEffect(() => {
    load();
    socket.on('admin:signups', load); // 숫자만 오지만 목록 내용이 필요해서 다시 불러옴 (요청 수가 많지 않음 — 최대 100)
    return () => socket.off('admin:signups', load);
  }, [load]);

  const decide = async (r, action) => {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/signup-requests/${r.id}/${action}`, {
        method: 'POST',
        token,
      });
      setDone(action === 'approve' ? `${r.nickname}님을 승인했어요. 신규 입사자 안내 방으로 들어가고, 부서는 조직 탭에서 정해 주세요.` : `${r.nickname}님의 가입 요청을 거절했어요.`);
      setAsking(null);
      if (action === 'approve') onApproved?.();
    } catch (e) {
      setError(e.message);
      if (e.code === 'SIGNUP_REQUEST_GONE') setAsking(null); // 다른 관리자가 먼저 처리함 → 목록만 새로
    } finally {
      setBusy(false);
      load();
    }
  };

  const requests = data?.requests ?? [];
  const canDecide = Boolean(data?.canDecide);

  return (
    <section className="adm-card sgn-card" aria-label="가입 요청">
      <header className="adm-card-head sgn-head">
        <h2>가입 요청 {requests.length > 0 && <span className="adm-tab-badge">{requests.length}</span>}</h2>
        {data && !canDecide && <small className="muted">승인 · 거절은 최종 관리자만 할 수 있어요.</small>}
      </header>
      {error && (
        <p className="form-error adm-pad" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="usr-done adm-pad" role="status">
          {done}
        </p>
      )}
      {!data && !error && <p className="muted adm-pad">불러오는 중…</p>}
      {data && requests.length === 0 && <p className="muted adm-pad sgn-empty">승인을 기다리는 가입 요청이 없어요.</p>}
      {requests.length > 0 && (
        <ul className="sgn-list">
          {requests.map((r) => {
            const ask = asking?.id === r.id ? asking.action : null;
            return (
              <li key={r.id} className={ask ? 'asking' : ''}>
                <div className="sgn-who">
                  {/* 이름 · 아이디는 한 줄 (sgn-who 가 grid 라 따로 두면 칸이 나뉨) */}
                  <span className="sgn-name">
                    <strong>{r.nickname}</strong> <small className="muted">@{r.username}</small>
                  </span>
                  <small className="muted sgn-contact">{[r.workEmail, r.officePhone, r.mobilePhone].filter(Boolean).join(' · ')}</small>
                  <small className="muted">
                    {when(r.createdAt)} 요청
                    {[r.device, ipText(r.ip)].filter(Boolean).length ? ` · ${[r.device, ipText(r.ip)].filter(Boolean).join(' · ')}` : ''}
                  </small>
                </div>
                {!ask && (
                  <div className="sgn-actions">
                    <button type="button" className="adm-btn" onClick={() => setAsking({ id: r.id, action: 'reject' })} disabled={!canDecide || busy}>
                      거절
                    </button>
                    <button type="button" className="adm-btn primary" onClick={() => setAsking({ id: r.id, action: 'approve' })} disabled={!canDecide || busy}>
                      승인
                    </button>
                  </div>
                )}
                {ask && (
                  <div className="sgn-ask">
                    <p>
                      {ask === 'approve' ? (
                        <>
                          <strong>{r.nickname}</strong>님을 승인할까요?
                          <br />
                          <small className="muted">계정이 생겨 바로 로그인할 수 있고, 신규 입사자 안내 방으로 들어가요.</small>
                        </>
                      ) : (
                        <>
                          <strong>{r.nickname}</strong>님의 가입 요청을 거절할까요?
                          <br />
                          <small className="muted">요청 내용은 지워지고 계정은 만들어지지 않아요. 같은 아이디로 다시 요청할 수는 있어요.</small>
                        </>
                      )}
                    </p>
                    <div className="dialog-buttons">
                      <button type="button" onClick={() => setAsking(null)} disabled={busy} autoFocus>
                        취소
                      </button>
                      <button type="button" className={ask === 'approve' ? 'primary' : 'danger-fill'} onClick={() => decide(r, ask)} disabled={busy}>
                        {busy ? '처리 중…' : ask === 'approve' ? '승인하기' : '거절하기'}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
