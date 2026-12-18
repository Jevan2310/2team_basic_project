import { useState } from 'react';
import { api } from '../../lib/api.js';
import { FormError } from '../auth/AuthFields.jsx';
import { PLEDGE_ITEMS } from '../../legal/SecurityPledge.jsx';
import { SECURITY_PLEDGE } from '../../../../shared/legal.js';

// 보안 서약 (2026-12-18): 설정 › 보안을 처음 쓸 때 한 번. 동의해야 본인 확인 수단을 등록할 수 있음
//   동의하면 서버가 시각 · 버전 · IP 를 남김 (user_consents). 내용이 바뀌면(버전) 다시 동의
export default function PledgeCard({ token, onAgreed }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const agree = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/security/pledge', { method: 'POST', body: { agree: true, version: SECURITY_PLEDGE.version }, token });
      onAgreed();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="profile-group pledge-card" aria-labelledby="pg-pledge">
      <h2 id="pg-pledge" className="profile-group-title">보안 서약</h2>
      <p className="settings-desc">본인 확인 수단을 등록하기 전에 아래 약속을 읽고 동의해 주세요.</p>
      <ol className="pledge-list">
        {PLEDGE_ITEMS.map((it) => (
          <li key={it.title}>
            <strong>{it.title}</strong>
            <span>{it.body}</span>
          </li>
        ))}
      </ol>
      <label className="otp-check">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        위 내용을 읽었고 지키겠습니다
      </label>
      <small className="muted">동의한 시각 · 서약 버전({SECURITY_PLEDGE.version})이 기록돼요. 서약 내용이 바뀌면 다시 동의해야 해요.</small>
      <FormError>{error}</FormError>
      <div className="passkey-actions">
        <button type="button" onClick={agree} disabled={!checked || busy}>
          동의하고 계속
        </button>
      </div>
    </section>
  );
}
