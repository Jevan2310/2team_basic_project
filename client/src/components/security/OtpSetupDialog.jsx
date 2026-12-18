import { useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';
import { api } from '../../lib/api.js';
import QrCode from './QrCode.jsx';
import RecoveryCodes from './RecoveryCodes.jsx';

// OTP 켜기: ① 지금 비밀번호 → ② QR 찍고 6자리 → ③ 복구 코드 (한 번만)
export default function OtpSetupDialog({ token, onClose, onEnabled }) {
  const [step, setStep] = useState('password'); // password | scan | recovery
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState(null); // { secret, uri }
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showKey, setShowKey] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const start = (e) => {
    e.preventDefault();
    run(async () => {
      setSetup(await api('/security/otp/setup', { method: 'POST', body: { currentPassword: password }, token }));
      setPassword('');
      setStep('scan');
    });
  };

  const enable = (e) => {
    e.preventDefault();
    run(async () => {
      const data = await api('/security/otp/enable', { method: 'POST', body: { code }, token });
      setCodes(data.recoveryCodes);
      setStep('recovery');
      onEnabled(); // 상태는 바로 "켜짐"으로 (복구 코드 창을 그냥 닫아도)
    });
  };

  // 비밀 값을 4글자씩 띄워서 (앱에 직접 넣을 때 읽기 쉽게)
  const spaced = setup?.secret.replace(/(.{4})/g, '$1 ').trim();

  return (
    <Dialog title="OTP 켜기" onClose={onClose} className="otp-dialog">
      {step === 'password' && (
        <form className="dialog-form" onSubmit={start}>
          <p>본인 확인을 위해 지금 비밀번호를 넣어 주세요.</p>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="지금 비밀번호"
            placeholder="지금 비밀번호"
            autoFocus
            required
          />
          <FormError>{error}</FormError>
          <div className="dialog-buttons">
            <button type="button" onClick={onClose}>취소</button>
            <button type="submit" className="primary" disabled={busy || !password}>다음</button>
          </div>
        </form>
      )}

      {step === 'scan' && setup && (
        <form className="dialog-form" onSubmit={enable}>
          <ol className="otp-steps">
            <li>휴대폰에서 <strong>Google Authenticator</strong> 앱을 열고 [+] → [QR 코드 스캔]</li>
            <li>아래 QR을 찍으면 <strong>TAVO</strong> 항목이 생겨요</li>
            <li>앱에 보이는 6자리를 넣어 주세요</li>
          </ol>
          <div className="otp-qr">
            <QrCode text={setup.uri} size={184} label="OTP 등록 QR 코드" />
          </div>
          <button type="button" className="link-button" onClick={() => setShowKey((v) => !v)} aria-expanded={showKey}>
            {showKey ? '직접 입력 키 숨기기' : 'QR을 찍을 수 없나요? 키 직접 입력'}
          </button>
          {showKey && (
            <p className="otp-key">
              <code>{spaced}</code>
              <small className="muted">앱에서 [설정 키 입력] → 계정 이름은 아무거나, 키는 위 글자, 종류는 "시간 기준"</small>
            </p>
          )}
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            aria-label="앱의 6자리 코드"
            placeholder="6자리 코드"
            className="otp-code-input"
            autoFocus
            required
          />
          <FormError>{error}</FormError>
          <div className="dialog-buttons">
            <button type="button" onClick={onClose}>취소</button>
            <button type="submit" className="primary" disabled={busy || code.length !== 6}>켜기</button>
          </div>
        </form>
      )}

      {step === 'recovery' && <RecoveryCodes codes={codes} onDone={onClose} />}
    </Dialog>
  );
}
