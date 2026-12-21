import { useRef, useState } from 'react';
import Icon from '../common/Icon.jsx';
import { checkFiles } from '../../bot/botAttachments.js';
import { findMentions, mentionQuery } from './mentions.js';

// Enter = 보내기, Shift+Enter 줄바꿈. onAttach: 📎 (파일 공유 창 열기)
// commands (초안): "/" 로 시작하면 위에 명령 목록 → 고르면 onCommand(id) (휴가 신청·회의실 예약 등 카드 만들기 창)
//   insert 가 있는 명령은 입력칸에 그 글을 넣어 준다
// onTyping(hasText): 글을 쓸 때마다 불림 (입력 중 표시. 너무 자주 보내지 않는 건 부르는 쪽이 맡음)
// 챗봇 확장: onToggleBot 이 있으면 🤖 버튼 (켜면 봇에게 나만 보는 질문, botMode = 켜짐)
//   allowFiles: ➕ 로 봇에게 줄 파일을 붙임 (봇 방·🤖 켰을 때). onSend(content, files) 로 같이 넘긴다
// 멘션 (2026-12-21): people 이 있으면 "@" 를 칠 때 그 사람들 목록 → 고르면 "@이름 " 을 넣는다.
//   보낼 때 글 속 @이름 을 people 에서 찾아 onSend(content, files, mentions) 의 mentions(사용자 id 목록)로

export default function MessageInput({ onSend, onTyping, disabled, onAttach, placeholder = '메시지 입력', commands = [], onCommand, botMode = false, onToggleBot, allowFiles = false, people = [] }) {
  const [files, setFiles] = useState([]); // 봇에게 줄 파일
  const fileInput = useRef(null);
  const pickFiles = (list) => {
    const next = [...files, ...list];
    const problem = checkFiles(next);
    if (problem) setError(problem);
    else {
      setError('');
      setFiles(next);
    }
  };
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0); // 명령 목록에서 고른 줄

  const taRef = useRef(null);
  const [caret, setCaret] = useState(0); // 입력칸 커서 자리 (멘션 목록용)
  const [closedAt, setClosedAt] = useState(-1); // Esc 로 닫은 '@' 자리 (새 '@' 를 치면 다시 뜸)

  // "/휴" 처럼 / 로 시작하고 띄어쓰기가 없을 때만 명령 목록
  const query = text.startsWith('/') && !/\s/.test(text) ? text.slice(1) : null;
  const matches = query === null ? [] : commands.filter((c) => c.cmd.slice(1).startsWith(query) || c.label.includes(query));
  // 멘션 목록: 명령 목록이 없을 때, 커서 앞이 "@글자" 이면 이름 · 부서에 그 글자가 든 사람 (6명까지)
  const found = matches.length || !people.length ? null : mentionQuery(text, caret);
  const mq = found && found.start !== closedAt ? found : null;
  const people6 = mq ? people.filter((p) => p.nickname.includes(mq.query) || (p.department ?? '').includes(mq.query)).slice(0, 6) : [];
  const menu = matches.length ? matches : people6;
  const showMenu = menu.length > 0;

  // 사람을 고름: "@글자" 를 "@이름 " 으로 바꾸고 커서를 그 뒤로
  const pickPerson = (p) => {
    setActive(0);
    const insert = `@${p.nickname} `;
    const next = text.slice(0, mq.start) + insert + text.slice(caret);
    const at = mq.start + insert.length;
    setText(next);
    setCaret(at);
    requestAnimationFrame(() => {
      taRef.current?.focus();
      taRef.current?.setSelectionRange(at, at);
    });
  };

  const pick = (c) => {
    if (!matches.length) return pickPerson(c);
    setActive(0);
    if (c.insert) {
      setText(c.insert);
      return;
    }
    setText('');
    onCommand?.(c.id);
  };

  // 3. 보내는 순간 입력칸을 비우고(그동안 새로 쓰는 글은 그대로 남음), 실패하면 보낸 글을 되돌려 놓는다
  //    (봇 질문만. 일반 글은 실패한 말풍선이 남아서 여기로 실패가 오지 않음 — chat/outbox.js)
  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setError('');
    setText('');
    const sentFiles = allowFiles ? files : [];
    if (sentFiles.length) setFiles([]);
    const result = await onSend(content, sentFiles, people.length ? findMentions(content, people) : []);
    setSending(false);
    if (!result.ok) {
      if (sentFiles.length) setFiles((now) => (now.length ? now : sentFiles));
      setError(result.message);
      setText((typed) => (typed ? `${content}\n${typed}` : content)); // 보낸 글 복구. 그사이 새로 쓴 게 있으면 그 앞에 붙임 (버리지 않게)
    }
  };

  const onKeyDown = (e) => {
    // 한글 입력 중(조합 중) Enter는 글자 확정용이라 무시.
    // Safari 는 조합을 끝내는 Enter 에서 isComposing 이 false 라 keyCode 229 로 한 번 더 확인
    const composing = e.nativeEvent.isComposing || e.keyCode === 229;
    if (showMenu && !composing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((i) => (i + step + menu.length) % menu.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(menu[Math.min(active, menu.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (matches.length) setText('');
        else setClosedAt(mq.start); // 멘션 목록만 닫기 (글은 그대로)
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !composing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="msg-input">
      {error && <p className="form-error">{error}</p>}
      {showMenu && (
        <ul className="slash-menu" role="listbox" aria-label={matches.length ? '명령' : '부를 사람'}>
          {menu.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => e.preventDefault()} // 입력칸 포커스 유지
                onClick={() => pick(c)}
              >
                {matches.length ? (
                  <>
                    <span className="slash-cmd">{c.cmd}</span>
                    <span className="slash-desc">{c.desc}</span>
                  </>
                ) : (
                  <>
                    <span className="slash-cmd mention-name">@{c.nickname}</span>
                    <span className="slash-desc">{c.department ?? ''}</span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {allowFiles && files.length > 0 && (
        <ul className="bot-attach-list" aria-label="봇에게 줄 파일">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name}
              <button type="button" className="link-button" onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))} aria-label={`${f.name} 빼기`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="msg-input-row">
        {onToggleBot && (
          <button
            type="button"
            className={`msg-bot-toggle ${botMode ? 'active' : ''}`}
            onClick={onToggleBot}
            aria-pressed={botMode}
            title={botMode ? '봇에게 묻는 중 (나만 보여요). 누르면 일반 메시지로' : '봇에게 묻기 (답은 나만 보여요)'}
            aria-label="봇에게 묻기"
          >
            <Icon name="cpu-bot" size={20} />
          </button>
        )}
        {allowFiles && (
          <>
            <button type="button" className="msg-attach" onClick={() => fileInput.current?.click()} disabled={disabled} title="봇에게 파일 주기 (드라이브에 저장할 때)" aria-label="봇에게 파일 주기">
              <Icon name="upload" />
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                pickFiles([...e.target.files]);
                e.target.value = '';
              }}
            />
          </>
        )}
        {onAttach && !botMode && (
          <button type="button" className="msg-attach" onClick={onAttach} disabled={disabled} title="드라이브 파일 공유" aria-label="파일 공유">
            <Icon name="paperclip" />
          </button>
        )}
        <div className="msg-field">
        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setActive(0);
            // "/" 명령을 고르는 중은 대화가 아니라서 입력 중으로 치지 않음
            const value = e.target.value.trim();
            onTyping?.(value !== '' && !value.startsWith('/'));
          }}
          onKeyDown={onKeyDown}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)} // 화살표 · 클릭으로 커서를 옮길 때
          placeholder={disabled ? '연결 중…' : placeholder}
          title="Enter 보내기, Shift+Enter 줄바꿈, /기안명"
          rows={1}
          maxLength={2000}
          disabled={disabled}
          aria-label="메시지 입력"
        />
        </div>
        <button type="button" className="msg-send" onClick={send} disabled={disabled || sending || !text.trim()} title="보내기 (Enter)" aria-label="보내기">
          <Icon name="send" size={20} />
        </button>
      </div>
    </div>
  );
}
