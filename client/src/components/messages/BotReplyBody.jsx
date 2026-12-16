import { useEffect, useState } from 'react';
import FileCard from './FileCard.jsx';
import { emitAck } from '../../lib/socket.js';
import { useAuth } from '../../auth/useAuth.js';
import { uploadHeld, hasFiles } from '../../bot/botAttachments.js';

// 봇 답 안쪽 (봇 방 메시지·나만 보는 답 공통)
//   글 + 출처 카드(sources) + 찾은 파일 카드(files) + 확인 카드(confirm: [실행]/[취소]) + 할 일(action: 올리기) + [방에 공유](shareToken)
// 파일 카드는 보는 사람 권한으로 다시 확인 (못 보면 🔒)
const ids = (list) => (Array.isArray(list) ? list.filter(Number.isInteger) : []);

function ConfirmButtons({ confirm }) {
  const [state, setState] = useState('idle'); // idle | busy | done | cancelled
  const [error, setError] = useState('');
  if (state === 'done') return <p className="bot-confirm-state">실행했어요.</p>;
  if (state === 'cancelled') return <p className="bot-confirm-state">취소했어요.</p>;
  const run = async () => {
    setState('busy');
    setError('');
    const result = await emitAck('bot:confirm', { token: confirm.token }, 30000);
    if (result.ok) setState('done');
    else {
      setState('idle');
      setError(result.message);
    }
  };
  return (
    <div className="bot-confirm">
      {error && <p className="form-error">{error}</p>}
      <div className="bot-confirm-buttons">
        <button type="button" onClick={() => setState('cancelled')} disabled={state === 'busy'}>취소</button>
        <button type="button" className="primary" onClick={run} disabled={state === 'busy'}>{state === 'busy' ? '실행 중…' : '실행'}</button>
      </div>
    </div>
  );
}

// 파일을 붙인 탭에서만 올린다. 다른 탭·새로 고침 뒤에는 (이미 올렸거나 파일이 없으니) 안내만
function UploadAction({ action }) {
  const [mine] = useState(() => hasFiles(action.attachKey));
  return mine ? <UploadRun action={action} /> : <p className="bot-confirm-state">올리기는 파일을 붙인 창에서 진행돼요.</p>;
}

function UploadRun({ action }) {
  const { token } = useAuth();
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null); // { files } | { error }
  useEffect(() => {
    let alive = true;
    uploadHeld(action.attachKey, action.folderId, token, (p) => alive && setProgress(p))
      .then((r) => alive && setResult({ files: r.files ?? [] }))
      .catch((err) => alive && setResult({ error: err.message }));
    return () => {
      alive = false;
    };
  }, [action.attachKey, action.folderId, token]);
  if (!result) return <p className="bot-confirm-state">올리는 중… {Math.round(progress * 100)}%</p>;
  if (result.error) return <p className="form-error">{result.error}</p>;
  return (
    <div className="bot-sources">
      <span className="bot-sources-label">저장한 파일 {result.files.length}개</span>
      {result.files.map((f) => (
        <FileCard key={f.id} fileId={f.id} />
      ))}
    </div>
  );
}

function ShareButton({ token }) {
  const [state, setState] = useState('idle'); // idle | busy | done
  const [error, setError] = useState('');
  if (state === 'done') return <p className="bot-confirm-state">방에 공유했어요.</p>;
  const share = async () => {
    setState('busy');
    const result = await emitAck('bot:share', { token });
    if (result.ok) setState('done');
    else {
      setState('idle');
      setError(result.message);
    }
  };
  return (
    <div className="bot-share">
      {error && <span className="form-error">{error}</span>}
      <button type="button" className="link-button" onClick={share} disabled={state === 'busy'} title="이 답을 방 사람들도 보게 봇 메시지로 남겨요">
        방에 공유
      </button>
    </div>
  );
}

export default function BotReplyBody({ reply }) {
  const sources = ids(reply.sources);
  const files = ids(reply.files).filter((id) => !sources.includes(id));
  return (
    <div className="bot-answer">
      {reply.sharedBy?.nickname && (
        <span className="bot-shared-by">
          ↪ {reply.sharedBy.nickname}님이 {reply.sharedFrom ? `${reply.sharedFrom}에서 ` : ''}전달한 AI 답
        </span>
      )}
      {reply.question && <p className="bot-shared-q">Q. {reply.question}</p>}
      <div className="bot-text">{reply.content}</div>
      {files.length > 0 && (
        <div className="bot-sources">
          <span className="bot-sources-label">파일</span>
          {files.map((id) => (
            <FileCard key={id} fileId={id} />
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="bot-sources">
          <span className="bot-sources-label">출처</span>
          {sources.map((id) => (
            <FileCard key={id} fileId={id} />
          ))}
        </div>
      )}
      {reply.confirm?.token && <ConfirmButtons confirm={reply.confirm} />}
      {reply.action?.type === 'upload' && <UploadAction action={reply.action} />}
      {reply.shareToken && <ShareButton token={reply.shareToken} />}
    </div>
  );
}
