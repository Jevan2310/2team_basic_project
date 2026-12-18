import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import OtpSetupDialog from '../../components/security/OtpSetupDialog.jsx';
import OtpConfirmDialog from '../../components/security/OtpConfirmDialog.jsx';

// 설정 › 보안 › OTP 인증 (2026-12-18): Google Authenticator 30초 6자리. 켜기 · 끄기 · 복구 코드 다시 만들기
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');

export default function OtpSettings({ token, onChanged }) {
  const [otp, setOtp] = useState(null); // { enabled, enabledAt, recoveryLeft }
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'setup' | 'disable' | 'regenerate'

  // 상태 읽기 → 화면에 넣기. alive: 화면을 떠난 뒤 늦게 온 답은 버림
  const fetchInto = useCallback(
    (alive = () => true) =>
      api('/security', { token })
        .then((s) => {
          if (!alive()) return;
          setOtp(s.otp);
          setError('');
        })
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
  // 켜기 · 끄기 · 복구 코드 뒤: 이 칸 + 보안 줄 오른쪽 상태도 새로
  const load = () => {
    fetchInto();
    onChanged?.();
  };

  return (
    <section className="profile-group security-group" aria-labelledby="pg-otp">
      <h2 id="pg-otp" className="profile-group-title">OTP 2단계 인증</h2>
      <p className="settings-desc">
        휴대폰의 <strong>Google Authenticator</strong> 앱에 30초마다 바뀌는 6자리가 떠요. 비밀번호에 더해 이 코드로 한 번 더 확인해요.
      </p>

      <div className="security-row">
        <div>
          <strong>
            OTP{' '}
            {otp && <span className={`security-badge ${otp.enabled ? 'on' : ''}`}>{otp.enabled ? '켜짐' : '꺼짐'}</span>}
          </strong>
          <small className="muted">
            {otp?.enabled ? `${dateOnly(otp.enabledAt)}부터 · 남은 복구 코드 ${otp.recoveryLeft}개` : '켜면 QR 코드를 앱으로 찍어 등록해요.'}
          </small>
          {otp?.enabled && otp.recoveryLeft <= 2 && (
            <small className="field-error">복구 코드가 {otp.recoveryLeft}개 남았어요. 다시 만들어 두세요.</small>
          )}
        </div>
        {otp &&
          (otp.enabled ? (
            <div className="security-buttons">
              <button type="button" className="secondary" onClick={() => setDialog('regenerate')}>복구 코드 다시 만들기</button>
              <button type="button" className="secondary" onClick={() => setDialog('disable')}>끄기</button>
            </div>
          ) : (
            <button type="button" onClick={() => setDialog('setup')}>켜기</button>
          ))}
      </div>

      {error && <small className="field-error" role="alert">{error}</small>}

      {dialog === 'setup' && <OtpSetupDialog token={token} onClose={() => setDialog(null)} onEnabled={load} />}
      {(dialog === 'disable' || dialog === 'regenerate') && (
        <OtpConfirmDialog mode={dialog} token={token} onClose={() => setDialog(null)} onDone={load} />
      )}
    </section>
  );
}
