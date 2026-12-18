import { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';
import { api } from '../../lib/api.js';
import { passkeyErrorText } from '../../lib/passkey.js';

// 패스키 창들 (2026-12-18): 추가 · 이름 바꾸기 · 지우기

// 지금 기기 이름 추측 (이름 칸 처음 값 — 바꿔도 됨)
function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android 휴대폰';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  return '';
}

// 추가: ① 지금 비밀번호 + 이름 → ② 기기 확인 창(지문 · 얼굴 · 화면 잠금 · 휴대폰 QR) → 저장
export function PasskeyAddDialog({ token, onClose, onAdded }) {
  const [password, setPassword] = useState('');
  const [name, setName] = useState(guessDeviceName);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('form'); // form | device
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const optionsJSON = await api('/security/passkeys/register/options', { method: 'POST', body: { currentPassword: password }, token });
      setStep('device');
      const response = await startRegistration({ optionsJSON });
      const data = await api('/security/passkeys/register/verify', { method: 'POST', body: { response, name }, token });
      onAdded(data.passkey);
      onClose();
    } catch (err) {
      setStep('form');
      setError(err.status ? err.message : passkeyErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="패스키 추가" onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={submit}>
        {step === 'device' ? (
          <p className="passkey-wait">
            <strong>기기 확인 창이 떴어요.</strong>
            <br />
            지문 · 얼굴 · 화면 잠금으로 확인해 주세요. 휴대폰에 만들려면 창의 QR을 휴대폰 카메라로 찍으면 돼요.
          </p>
        ) : (
          <>
            <p>본인 확인을 위해 지금 비밀번호를 넣고, 패스키 이름을 정해 주세요.</p>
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
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="패스키 이름" placeholder="이름 (예: 내 iPhone)" />
          </>
        )}
        <FormError>{error}</FormError>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary" disabled={busy || !password}>{busy ? '기다리는 중…' : '다음'}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function PasskeyRenameDialog({ passkey, token, onClose, onDone }) {
  const [name, setName] = useState(passkey.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/security/passkeys/${passkey.id}`, { method: 'PATCH', body: { name }, token });
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="패스키 이름 바꾸기" onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={submit}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="패스키 이름" autoFocus required />
        <FormError>{error}</FormError>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary" disabled={busy || !name.trim() || name.trim() === passkey.name}>저장</button>
        </div>
      </form>
    </Dialog>
  );
}

export function PasskeyDeleteDialog({ passkey, token, onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/security/passkeys/${passkey.id}`, { method: 'DELETE', body: { currentPassword: password }, token });
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="패스키 지우기" onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={submit}>
        <p>
          <strong>{passkey.name}</strong> 패스키를 지우면 그 기기로는 더 확인할 수 없어요. 기기에 저장된 패스키는 기기 설정에서 따로 지워 주세요.
        </p>
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="지금 비밀번호" placeholder="지금 비밀번호" autoFocus required />
        <FormError>{error}</FormError>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="danger-fill" disabled={busy || !password}>지우기</button>
        </div>
      </form>
    </Dialog>
  );
}
