import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import EmailVerifyDialog from '../../components/security/EmailVerifyDialog.jsx';

// 설정 › 보안 › 이메일 (2026-12-18, 예전 내 정보 화면의 메일 칸을 옮겨 옴)
//   메일은 보기만, 바꾸려면 [변경하기]
//   회사 메일: [변경하기] → 새 주소 → 새 주소로 온 6자리를 맞혀야 바뀜(바로 인증됨). 지금 메일이 인증 전이면 [인증하기]
//   구글 메일은 설정 › 내 정보로 옮김 (2026-12-18 — 본인 인증이 아니라 드라이브 공유용. 여기 있으면 구글 메일로 인증하려는 사람이 많았음)
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');

function Badge({ on }) {
  return <span className={`security-badge ${on ? 'on' : ''}`}>{on ? '인증됨' : '인증 안 됨'}</span>;
}

export default function EmailSettings({ token, onChanged }) {
  const { updateUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'verify' | 'change'

  const fetchInto = useCallback(
    (alive = () => true) =>
      api('/security', { token })
        .then((s) => alive() && setStatus(s.email))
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

  // 인증 · 변경이 끝나면: 상태 새로 + 화면의 내 정보(회사 메일)도 새로
  const onVerified = (data) => {
    if (data?.user) updateUser(data.user);
    if (data?.email) setStatus(data.email);
    else fetchInto();
    onChanged?.(); // 보안 줄 오른쪽 상태도 새로
  };

  return (
    <>
      <section className="profile-group security-group" aria-labelledby="pg-email-verify">
        <h2 id="pg-email-verify" className="profile-group-title">회사 메일</h2>
        <p className="settings-desc settings-desc-sub">본인 인증에는 회사 메일을 써요. 구글 메일은 설정 › 내 정보에서 넣어요.</p>
        {status?.demo && (
          <p className="settings-note">
            <strong>시연 모드</strong> — 서버에 메일 계정이 없어서, 인증 코드를 메일 대신 화면에 보여 줘요.
          </p>
        )}

        <div className="security-row">
          <div>
            <strong>회사 메일 {status?.workEmail && <Badge on={status.workVerified} />}</strong>
            <small className="muted">
              {!status
                ? ' '
                : !status.workEmail
                  ? '회사 메일이 없어요. [넣기]로 넣고 인증해 주세요.'
                  : status.workVerified
                    ? `${status.workEmail} · ${dateOnly(status.workVerifiedAt)} 인증`
                    : `${status.workEmail} · 메일로 받은 6자리로 인증해 주세요.`}
            </small>
          </div>
          {status && (
            <div className="security-buttons">
              {status.workEmail && !status.workVerified && (
                <button type="button" onClick={() => setDialog('verify')}>인증하기</button>
              )}
              <button type="button" className={status.workEmail ? 'secondary' : ''} onClick={() => setDialog('change')}>
                {status.workEmail ? '변경하기' : '넣기'}
              </button>
            </div>
          )}
        </div>

        {error && <small className="field-error" role="alert">{error}</small>}
      </section>

      {(dialog === 'verify' || dialog === 'change') && (
        <EmailVerifyDialog mode={dialog} current={status?.workEmail} token={token} onClose={() => setDialog(null)} onDone={onVerified} />
      )}
    </>
  );
}
