import { useState } from 'react';

// 복구 코드 10개를 한 번만 보여 주는 칸 — 복사 · 내려받기 + "저장했어요" 를 체크해야 [완료]
export default function RecoveryCodes({ codes, onDone }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `TAVO OTP 복구 코드 (한 번씩만 쓸 수 있어요)\n\n${codes.join('\n')}\n`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'tavo-otp-recovery-codes.txt' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="otp-recovery">
      <p>휴대폰을 잃어버리면 6자리 대신 아래 코드를 <strong>한 번씩</strong> 쓸 수 있어요. 이 창을 닫으면 다시 볼 수 없으니 안전한 곳에 저장해 두세요.</p>
      <ol className="otp-recovery-list">
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <div className="dialog-buttons otp-recovery-tools">
        <button type="button" onClick={copy}>{copied ? '복사했어요' : '복사'}</button>
        <button type="button" onClick={download}>내려받기 (.txt)</button>
      </div>
      <label className="otp-check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        복구 코드를 저장했어요
      </label>
      <div className="dialog-buttons">
        <button type="button" className="primary" disabled={!saved} onClick={onDone}>
          완료
        </button>
      </div>
    </div>
  );
}
