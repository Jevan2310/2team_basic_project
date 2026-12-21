import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useCompany } from '../../lib/company.js';
import Dialog from '../common/Dialog.jsx';
import { FormError } from '../auth/AuthFields.jsx';
import { BOT_NAME_MAX, DEFAULT_BOT_NAME, botNameError, cleanBotName } from '../../../../shared/botName.js';

// AI 비서 이름 짓기 (2026-12-21, 설정 › 내 정보). 나에게만 보이고, 비우면 기본 이름 (shared/botName.js)
// 추천 이름: 기본 · "AI 비서" · "<회사 이름> AI" — 누르면 칸에 채워짐
export default function BotNameDialog({ current, token, onClose, onSaved }) {
  const company = useCompany();
  const [value, setValue] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const suggestions = [...new Set([DEFAULT_BOT_NAME, 'AI 비서', company?.name ? `${company.name} AI` : null].filter(Boolean))];
  const next = cleanBotName(value);
  const unchanged = next === cleanBotName(current);

  const save = async (e) => {
    e.preventDefault();
    const problem = botNameError(value);
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      const data = await api('/users/me/bot-name', { method: 'PUT', body: { botName: next ?? '' }, token });
      onSaved(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="AI 비서 이름" onClose={onClose} className="otp-dialog">
      <form className="dialog-form" onSubmit={save}>
        <ul className="email-hints">
          <li>봇 방 · 대화 창 · 알림에서 이 이름으로 불러요. <strong>나에게만</strong> 보여요.</li>
          <li>비워 두면 기본 이름 <strong>{DEFAULT_BOT_NAME}</strong>이에요.</li>
        </ul>
        <div className="botname-suggest" role="group" aria-label="추천 이름">
          {suggestions.map((s) => (
            <button key={s} type="button" className={next === s || (!next && s === DEFAULT_BOT_NAME) ? 'on' : ''} onClick={() => setValue(s === DEFAULT_BOT_NAME ? '' : s)}>
              {s}
            </button>
          ))}
        </div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={BOT_NAME_MAX}
          placeholder={`${DEFAULT_BOT_NAME} (비우면 기본 이름)`}
          aria-label="AI 비서 이름"
          autoFocus
        />
        <FormError>{error}</FormError>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary" disabled={busy || unchanged}>저장</button>
        </div>
      </form>
    </Dialog>
  );
}
