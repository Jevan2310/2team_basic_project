import { useCallback, useEffect, useRef, useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';
import { api } from '../../lib/api.js';

// 회사 메일 인증 · 변경 (2026-12-18)
//   mode 'verify': 열면 바로 지금 회사 메일로 6자리 → 코드 입력 → 인증
//   mode 'change': 새 주소 입력 → 새 주소로 6자리 → 코드 입력 → 맞히면 그때 회사 메일이 새 주소로 바뀌고 인증됨
// 다시 보내기는 1분 뒤부터. 시연 모드(서버에 Gmail 설정이 없을 때)면 메일 대신 화면에 코드를 보여 줌
const RESEND_SECONDS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailVerifyDialog({ mode = 'verify', current, token, onClose, onDone }) {
  const changing = mode === 'change';
  const [newEmail, setNewEmail] = useState('');
  const [sent, setSent] = useState(null); // { sentTo, demo, demoCode? }
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0); // 다시 보내기까지 남은 초
  const started = useRef(false);

  const send = useCallback(
    async (address) => {
      setBusy(true);
      setError('');
      try {
        const data = await api('/security/email/send', { method: 'POST', body: address ? { email: address } : {}, token });
        setSent(data);
        setCode('');
        setWait(RESEND_SECONDS);
      } catch (err) {
        setError(err.message);
        if (err.status === 429) setWait(60);
      } finally {
        setBusy(false);
      }
    },
    [token],
  );

  // 인증: 창을 열면 한 번 보냄 (StrictMode 로 두 번 그려져도 한 번만)
  useEffect(() => {
    if (changing || started.current) return;
    started.current = true;
    send();
  }, [changing, send]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const onSendNew = (e) => {
    e.preventDefault();
    const address = newEmail.trim();
    if (!EMAIL_RE.test(address)) return setError('메일 주소 모양을 확인해 주세요. (예: name@company.com)');
    if (current && address.toLowerCase() === current.toLowerCase()) return setError('지금 쓰는 메일과 같아요.');
    send(address);
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/security/email/verify', { method: 'POST', body: { code }, token });
      onDone(data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const title = changing ? (current ? '회사 메일 변경' : '회사 메일 넣기') : '회사 메일 인증';

  // 변경 1단계: 새 주소 입력
  if (changing && !sent) {
    return (
      <Dialog title={title} onClose={onClose} className="otp-dialog">
        <form className="dialog-form" onSubmit={onSendNew}>
          <p>새 메일 주소를 넣으면 그 주소로 6자리 코드를 보내요. 코드를 맞혀야 메일이 바뀌어요.</p>
          {current && <small className="muted">지금 메일: {current}</small>}
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            maxLength={254}
            placeholder="예) name@company.com"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="새 회사 메일"
            autoFocus
            required
          />
          <FormError>{error}</FormError>
          <div className="dialog-buttons">
            <button type="button" onClick={onClose}>취소</button>
            <button type="submit" className="primary" disabled={busy || !newEmail.trim()}>코드 보내기</button>
          </div>
        </form>
      </Dialog>
    );
  }

  return (
    <Dialog title={title} onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={verify}>
        {sent ? (
          <p>
            <strong>{sent.sentTo}</strong>(으)로 6자리 코드를 {sent.demo ? '만들었어요' : '보냈어요'}. 10분 안에 넣어 주세요.
          </p>
        ) : (
          <p>{busy ? '코드를 보내는 중이에요…' : '코드를 보내지 못했어요.'}</p>
        )}
        {sent?.demo && (
          <p className="email-demo-code">
            <small>시연 모드 — 메일 대신 여기에 보여 줘요</small>
            <code>{sent.demoCode}</code>
          </p>
        )}
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          aria-label="메일로 받은 6자리 코드"
          placeholder="6자리 코드"
          className="otp-code-input"
          disabled={!sent}
          autoFocus
        />
        <FormError>{error}</FormError>
        <div className="dialog-buttons email-dialog-buttons">
          <button type="button" className="email-resend" onClick={() => send(changing ? newEmail.trim() : undefined)} disabled={busy || wait > 0}>
            {wait > 0 ? `다시 보내기 (${wait}초)` : '다시 보내기'}
          </button>
          <span className="email-dialog-spacer" />
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary" disabled={busy || code.length !== 6}>{changing ? '인증하고 바꾸기' : '인증'}</button>
        </div>
      </form>
    </Dialog>
  );
}
