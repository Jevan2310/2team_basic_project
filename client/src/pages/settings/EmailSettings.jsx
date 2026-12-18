import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';
import { FormError } from '../../components/auth/AuthFields.jsx';
import EmailVerifyDialog from '../../components/security/EmailVerifyDialog.jsx';

// 설정 › 보안 › 이메일 (2026-12-18, 예전 내 정보 화면의 메일 칸을 옮겨 옴)
//   메일은 보기만, 바꾸려면 [변경하기]
//   회사 메일: [변경하기] → 새 주소 → 새 주소로 온 6자리를 맞혀야 바뀜(바로 인증됨). 지금 메일이 인증 전이면 [인증하기]
//   구글 메일(선택, 드라이브 구글 문서 공유용): [변경하기] → 새 주소 저장. 구글 계정 연결 주소와 같으면 자동으로 인증됨
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Badge({ on }) {
  return <span className={`security-badge ${on ? 'on' : ''}`}>{on ? '인증됨' : '인증 안 됨'}</span>;
}

// 구글 메일 바꾸기 · 지우기 (코드 없이 저장 — 인증은 구글 계정 연결로)
function GoogleEmailDialog({ current, token, onClose, onSaved }) {
  const [value, setValue] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    const v = value.trim();
    if (v && !EMAIL_RE.test(v)) return setError('메일 주소 모양을 확인해 주세요. (예: name@gmail.com)');
    setBusy(true);
    setError('');
    try {
      const data = await api('/users/me', { method: 'PATCH', body: { googleEmail: v }, token });
      onSaved(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="구글 메일 변경" onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={save}>
        <ul className="email-hints">
          <li>드라이브의 <strong>구글 문서 · 시트 · 슬라이드</strong>를 공유받을 때 써요.</li>
          <li>회사 메일이 구글 계정이 아니면 gmail 주소를 넣어 주세요. 비워 두면 구글 문서를 공유받을 수 없어요.</li>
          <li>문서를 공유하는 사람에게 이 주소가 보여요.</li>
        </ul>
        <input
          type="email"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={254}
          placeholder="예) name@gmail.com (비우면 지움)"
          autoCapitalize="none"
          spellCheck={false}
          aria-label="구글 메일"
          autoFocus
        />
        <FormError>{error}</FormError>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary" disabled={busy || value.trim() === (current ?? '')}>저장</button>
        </div>
      </form>
    </Dialog>
  );
}

export default function EmailSettings({ token, onChanged }) {
  const { updateUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'verify' | 'change' | 'google'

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
        <h2 id="pg-email-verify" className="profile-group-title">메일 주소</h2>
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

        <div className="security-row">
          <div>
            <strong>
              구글 메일 <small className="muted">선택</small> {status?.googleEmail && <Badge on={status.googleVerified} />}
            </strong>
            <small className="muted">
              {!status
                ? ' '
                : !status.googleEmail
                  ? '구글 문서 · 시트 · 슬라이드를 공유받을 때 써요.'
                  : status.googleVerified
                    ? `${status.googleEmail} · 구글 계정 연결로 확인됨`
                    : `${status.googleEmail} · 드라이브에서 같은 구글 계정을 연결하면 자동으로 인증돼요.`}
            </small>
          </div>
          {status && (
            <button type="button" className="secondary" onClick={() => setDialog('google')}>
              {status.googleEmail ? '변경하기' : '넣기'}
            </button>
          )}
        </div>
        {error && <small className="field-error" role="alert">{error}</small>}
      </section>

      {(dialog === 'verify' || dialog === 'change') && (
        <EmailVerifyDialog mode={dialog} current={status?.workEmail} token={token} onClose={() => setDialog(null)} onDone={onVerified} />
      )}
      {dialog === 'google' && (
        <GoogleEmailDialog
          current={status?.googleEmail}
          token={token}
          onClose={() => setDialog(null)}
          onSaved={(user) => {
            updateUser(user);
            fetchInto();
            onChanged?.();
          }}
        />
      )}
    </>
  );
}
