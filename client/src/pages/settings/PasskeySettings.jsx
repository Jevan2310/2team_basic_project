import { useCallback, useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { api } from '../../lib/api.js';
import { PasskeyAddDialog, PasskeyRenameDialog, PasskeyDeleteDialog } from '../../components/security/PasskeyDialogs.jsx';
import { passkeyErrorText } from '../../lib/passkey.js';

// 설정 › 보안 › 패스키 (2026-12-18): 지문 · 얼굴 · 화면 잠금으로 확인. 서버에는 공개 키만
//   추가 · 이름 바꾸기 · 지우기 · "이 기기로 확인해 보기". 패스키는 주소에 묶여서, 다른 주소에서 만든 것은 "다른 주소" 로 표시
const dateOnly = (s) => (s ? String(s).slice(0, 10) : '');

export default function PasskeySettings({ token, onChanged }) {
  const [passkeys, setPasskeys] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [testing, setTesting] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'rename' | 'delete', passkey? }
  const supported = browserSupportsWebAuthn();

  const fetchInto = useCallback(
    (alive = () => true) =>
      api('/security', { token })
        .then((s) => alive() && setPasskeys(s.passkeys))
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
  const load = () => {
    fetchInto();
    onChanged?.();
  };

  const here = passkeys?.filter((p) => p.here) ?? [];

  const tryIt = async () => {
    setTesting(true);
    setError('');
    setNote('');
    try {
      const optionsJSON = await api('/security/passkeys/test/options', { method: 'POST', token });
      const response = await startAuthentication({ optionsJSON });
      const data = await api('/security/passkeys/test/verify', { method: 'POST', body: { response }, token });
      setNote(`✓ "${data.passkey.name}" 패스키로 확인됐어요.`);
      load();
    } catch (err) {
      setError(err.status ? err.message : passkeyErrorText(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="profile-group security-group" aria-labelledby="pg-passkey">
      <h2 id="pg-passkey" className="profile-group-title">패스키</h2>
      <p className="settings-desc">
        {/* 문장마다 줄을 나눔 (2026-12-18 포너) */}
        비밀번호 대신 <strong>지문 · 얼굴 · 화면 잠금</strong>으로 본인을 확인해요.
        <br />
        PC에서는 확인 창의 QR을 휴대폰으로 찍어 휴대폰 패스키를 쓸 수도 있어요.
      </p>
      {!supported && <p className="settings-note">이 브라우저는 패스키를 지원하지 않아요.</p>}

      {passkeys?.length === 0 && <small className="muted">아직 등록한 패스키가 없어요.</small>}
      {passkeys?.map((p) => (
        <div className="security-row" key={p.id}>
          <div>
            <strong>
              {p.name}{' '}
              {p.here === false && <span className="security-badge" title={`${p.rpID} 에서 만든 패스키`}>다른 주소</span>}
              {p.backedUp && <span className="security-badge on">동기화</span>}
            </strong>
            <small className="muted">
              {dateOnly(p.createdAt)} 추가 · {p.lastUsedAt ? `마지막 사용 ${dateOnly(p.lastUsedAt)}` : '아직 안 씀'}
            </small>
          </div>
          <div className="security-buttons">
            <button type="button" className="secondary" onClick={() => setDialog({ kind: 'rename', passkey: p })}>이름</button>
            <button type="button" className="secondary" onClick={() => setDialog({ kind: 'delete', passkey: p })}>지우기</button>
          </div>
        </div>
      ))}

      <div className="security-buttons passkey-actions">
        {here.length > 0 && (
          <button type="button" className="secondary" onClick={tryIt} disabled={testing || !supported}>
            {testing ? '기기 확인 중…' : '이 기기로 확인해 보기'}
          </button>
        )}
        <button type="button" onClick={() => setDialog({ kind: 'add' })} disabled={!supported}>
          패스키 추가
        </button>
      </div>
      {note && <small className="passkey-ok" role="status">{note}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}

      {dialog?.kind === 'add' && <PasskeyAddDialog token={token} onClose={() => setDialog(null)} onAdded={load} />}
      {dialog?.kind === 'rename' && <PasskeyRenameDialog passkey={dialog.passkey} token={token} onClose={() => setDialog(null)} onDone={load} />}
      {dialog?.kind === 'delete' && <PasskeyDeleteDialog passkey={dialog.passkey} token={token} onClose={() => setDialog(null)} onDone={load} />}
    </section>
  );
}
