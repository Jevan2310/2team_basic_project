import { useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';
import { api } from '../../lib/api.js';
import RecoveryCodes from './RecoveryCodes.jsx';

// OTP 끄기 · 복구 코드 다시 만들기 — 지금 비밀번호 + OTP 6자리(또는 복구 코드)를 확인한 뒤에만
//   mode: 'disable' | 'regenerate'
const TEXT = {
  disable: { title: 'OTP 끄기', path: '/security/otp/disable', button: '끄기', note: 'OTP를 끄면 복구 코드도 모두 지워져요.' },
  regenerate: { title: '복구 코드 다시 만들기', path: '/security/otp/recovery-codes', button: '다시 만들기', note: '새 코드를 만들면 예전 복구 코드는 모두 못 써요.' },
};

export default function OtpConfirmDialog({ mode, token, onClose, onDone }) {
  const t = TEXT[mode];
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api(t.path, { method: 'POST', body: { currentPassword: password, code }, token });
      onDone();
      if (data.recoveryCodes) setCodes(data.recoveryCodes);
      else onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={t.title} onClose={onClose} className="otp-dialog">
      {codes ? (
        <RecoveryCodes codes={codes} onDone={onClose} />
      ) : (
        <form className="dialog-form" onSubmit={submit}>
          <p>{t.note}</p>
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
          <input
            autoComplete="one-time-code"
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label="OTP 6자리 또는 복구 코드"
            placeholder="OTP 6자리 또는 복구 코드"
            required
          />
          <FormError>{error}</FormError>
          <div className="dialog-buttons">
            <button type="button" onClick={onClose}>취소</button>
            <button type="submit" className={mode === 'disable' ? 'danger-fill' : 'primary'} disabled={busy || !password || !code.trim()}>
              {t.button}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
