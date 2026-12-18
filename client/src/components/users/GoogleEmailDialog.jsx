import { useState } from 'react';
import { api } from '../../lib/api.js';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 구글 메일 바꾸기 · 지우기 (2026-12-18: 설정 › 내 정보로 옮김 — 본인 인증이 아니라 드라이브 구글 문서 공유용이라,
// 이메일 인증 화면에 있으면 구글 메일로 인증하려는 사람이 많았음). 코드 없이 저장 — 구글 계정 연결 주소와 같으면 자동으로 확인됨
export default function GoogleEmailDialog({ current, token, onClose, onSaved }) {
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

