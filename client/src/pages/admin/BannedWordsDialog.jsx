import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';

// 금칙어 관리 창 (2026-12-18, 대시보드 '채팅에서 확인할 것' → '금칙어 관리')
//   기본 목록은 켜고 끌 수만, 더한 낱말은 빼면 사라짐. 걸려도 보내기는 막지 않고 대시보드에 기록만
//   서버: GET · POST /api/admin/banned-words, DELETE /api/admin/banned-words/:word (worker/src/modules/messages/profanity.js)
const WORD_MAX = 20;

export default function BannedWordsDialog({ onClose }) {
  const { token } = useAuth();
  const [words, setWords] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api('/admin/banned-words', { token })
      .then((d) => setWords(d.words))
      .catch((e) => setError(e.message));
  }, [token]);
  useEffect(load, [load]);

  const run = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy('');
    }
  };
  const add = async (e) => {
    e.preventDefault();
    const word = input.trim();
    if (!word) return;
    if (await run('add', () => api('/admin/banned-words', { method: 'POST', token, body: { word } }))) setInput('');
  };
  const turnOn = (w) => run(w.word, () => api('/admin/banned-words', { method: 'POST', token, body: { word: w.word } }));
  const turnOff = (w) => run(w.word, () => api(`/admin/banned-words/${encodeURIComponent(w.word)}`, { method: 'DELETE', token }));

  const base = words?.filter((w) => w.source === 'default') ?? [];
  const custom = words?.filter((w) => w.source === 'custom') ?? [];
  return (
    <Dialog title="금칙어 관리" className="bw-dialog" onClose={onClose}>
      <div className="bw">
        <p className="bw-note">
          채팅 글에 이 낱말이 있으면 보내기는 그대로 되고, 대시보드 '채팅에서 확인할 것'에 기록만 남아요. 낱말 사이의 숫자 · 기호는 무시해요 (씨1발 → 씨발). 바꾼 목록은 1분 안에 반영돼요.
        </p>

        <form className="bw-add" onSubmit={add}>
          <input
            id="banned-word-input"
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, WORD_MAX))}
            placeholder="더할 낱말 (띄어쓰기 없이)"
            aria-label="더할 금칙어"
          />
          <button type="submit" className="adm-btn primary" disabled={!input.trim() || busy === 'add'}>
            더하기
          </button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}

        {words === null ? (
          <p className="muted">불러오는 중…</p>
        ) : (
          <>
            <h3 className="bw-head">
              더한 낱말 <span className="muted">{custom.length}개</span>
            </h3>
            {custom.length === 0 ? (
              <p className="muted bw-empty">아직 더한 낱말이 없어요.</p>
            ) : (
              <ul className="bw-chips">
                {custom.map((w) => (
                  <li key={w.word}>
                    <button type="button" className="bw-chip on" onClick={() => turnOff(w)} disabled={busy === w.word} aria-label={`${w.word} 빼기`}>
                      {w.word} <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <h3 className="bw-head">
              기본 목록 <span className="muted">{base.filter((w) => w.on).length}/{base.length}개 켜짐 · 누르면 켜고 꺼요</span>
            </h3>
            <ul className="bw-chips">
              {base.map((w) => (
                <li key={w.word}>
                  <button
                    type="button"
                    className={`bw-chip ${w.on ? 'on' : ''}`}
                    onClick={() => (w.on ? turnOff(w) : turnOn(w))}
                    disabled={busy === w.word}
                    aria-pressed={w.on}
                  >
                    {w.word}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
