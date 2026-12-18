import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../auth/useAuth.js';
import { getTrust, clearTrust } from '../../auth/trustStore.js';

// 설정 › 보안 › 기억된 브라우저 (2026-12-18, 로그인 2차 인증)
// 로그인 때 "이 브라우저 기억하기"를 체크한 브라우저 목록. 여기 있는 브라우저에서는 2차 인증을 건너뜀
//   - 7일 동안 안 쓰면 저절로 풀리고, 계속 써도 30일이 지나면 다시 확인 (서버 trust.service — 풀린 것은 목록에 안 나옴)
//   - [해제]: 그 브라우저에서 다음 로그인 때 다시 2차 인증. 로그인돼 있는 화면을 끊지는 않음 (끊으려면 관리자 강제 로그아웃)
//   - 지금 쓰는 브라우저는 "이 브라우저" 표시 (서버가 X-Trust-Token 을 보고 알려 줌)
// 기억을 없애는 쪽이라 비밀번호 확인은 받지 않는다 (남이 잠깐 내 화면에서 눌러도 보안이 약해지지 않음)
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
// 이 브라우저의 기억표를 헤더로 → 서버가 목록에서 "이 브라우저"를 표시
const trustHeaders = (username) => {
  const t = getTrust(username);
  return t ? { 'X-Trust-Token': t } : undefined;
};

export default function TrustedBrowsers({ token, onChanged }) {
  const { user } = useAuth();
  const [data, setData] = useState(null); // { browsers, idleDays, maxDays, max }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const username = user?.username;

  const fetchInto = useCallback(
    (alive = () => true) =>
      api('/auth/trusted-browsers', { token, headers: trustHeaders(username) })
        .then((d) => alive() && setData(d))
        .catch((err) => alive() && setError(err.message)),
    [token, username],
  );
  useEffect(() => {
    let alive = true;
    fetchInto(() => alive);
    return () => {
      alive = false;
    };
  }, [fetchInto]);

  // 해제 (id 가 없으면 전부). 지금 브라우저가 포함되면 이 브라우저의 기억표도 지움 → 다음 로그인부터 다시 물어봄
  const revoke = async (b) => {
    setBusy(true);
    setError('');
    try {
      await api(b ? `/auth/trusted-browsers/${b.id}` : '/auth/trusted-browsers', { method: 'DELETE', token });
      if (!b || b.current) clearTrust(username);
      await fetchInto();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const list = data?.browsers ?? [];
  return (
    <section className="profile-group security-group" aria-labelledby="pg-trust">
      <h2 id="pg-trust" className="profile-group-title">기억된 브라우저</h2>
      {/* 문장마다 줄을 나눔 (2026-12-18 포너): 한 덩어리로 이어 쓰면 마침표가 있어도 읽기 어려움 */}
      <p className="settings-desc">
        로그인할 때 <strong>"이 브라우저 기억하기"</strong>를 체크한 브라우저예요.
        <br />
        여기서는 본인 확인(이메일 · OTP · 패스키)을 건너뛰어요.
      </p>
      {data && (
        <p className="settings-desc settings-desc-sub">
          {data.idleDays}일 동안 쓰지 않으면 저절로 풀리고, 계속 써도 {data.maxDays}일이 지나면 다시 확인해요.
          <br />
          최대 {data.max}개까지 기억해요.
        </p>
      )}

      {data && list.length === 0 && <small className="muted">기억된 브라우저가 없어요.</small>}
      {list.map((b) => (
        <div className="security-row" key={b.id}>
          <div>
            <strong>
              {b.device || '알 수 없는 기기'} {b.current && <span className="security-badge on">이 브라우저</span>}
            </strong>
            <small className="muted">
              {dateOnly(b.createdAt)} 기억 · 마지막 사용 {dateOnly(b.lastUsedAt)} · {dateOnly(b.expiresAt)}까지
              {b.ip && b.ip !== 'local' ? ` · ${b.ip}` : ''}
            </small>
          </div>
          <div className="security-buttons">
            <button type="button" className="secondary" onClick={() => revoke(b)} disabled={busy}>
              해제
            </button>
          </div>
        </div>
      ))}

      {list.length > 1 && (
        <div className="security-buttons passkey-actions">
          <button type="button" className="secondary" onClick={() => revoke(null)} disabled={busy}>
            모두 해제
          </button>
        </div>
      )}
      {error && <small className="field-error" role="alert">{error}</small>}
    </section>
  );
}
