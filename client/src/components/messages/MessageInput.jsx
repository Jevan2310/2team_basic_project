import { useLayoutEffect, useRef, useState } from 'react';
import Icon from '../common/Icon.jsx';
import { checkFiles } from '../../bot/botAttachments.js';
import { BOT_MENTION } from '../../lib/botMention.js';

// Enter = 보내기, Shift+Enter 줄바꿈. onAttach: 📎 (파일 공유 창 열기)
// commands (초안): "/" 로 시작하면 위에 명령 목록 → 고르면 onCommand(id) (휴가 신청·회의실 예약 등 카드 만들기 창)
//   insert 가 있는 명령은 입력칸에 그 글을 넣어 준다 (예: "@봇 ")
// onTyping(hasText): 글을 쓸 때마다 불림 (입력 중 표시. 너무 자주 보내지 않는 건 부르는 쪽이 맡음)
// 챗봇 확장: onToggleBot 이 있으면 🤖 버튼 (켜면 봇에게 나만 보는 질문, botMode = 켜짐)
//   allowFiles: ➕ 로 봇에게 줄 파일을 붙임 (봇 방·🤖 켰을 때). onSend(content, files) 로 같이 넘긴다
// 입력칸 뒤 거울 층에 복사할 글자 · 여백 스타일 (textarea 와 한 글자도 어긋나지 않게 계산된 값을 그대로)
const MIRROR_STYLE_KEYS = ['boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'tabSize'];

export default function MessageInput({ onSend, onTyping, disabled, onAttach, placeholder = '메시지 입력', commands = [], onCommand, botMode = false, onToggleBot, allowFiles = false }) {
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

  // "@봇" 파란 글씨 (2026-12-14 포너): textarea 는 글자 일부만 색을 바꿀 수 없어서
  // 같은 글을 그린 거울 층(.msg-field-mirror)을 뒤에 깔고, textarea 글자는 투명(커서만 보임)하게 해서 거울 글자가 비쳐 보이게 한다.
  // "@봇" 으로 시작할 때만 이렇게 하고, 평소엔 거울 없이 그대로
  const mention = BOT_MENTION.exec(text);
  const taRef = useRef(null);
  const mirrorRef = useRef(null);
  useLayoutEffect(() => {
    const ta = taRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    const cs = getComputedStyle(ta);
    for (const k of MIRROR_STYLE_KEYS) mirror.style[k] = cs[k];
    // 글이 길어 textarea 에 세로 스크롤바가 생기면 그만큼 글 폭이 줄어서 → 거울도 오른쪽 여백을 같이 늘려 줄바꿈 위치를 맞춤
    const bar = ta.offsetWidth - ta.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    mirror.style.paddingRight = `${parseFloat(cs.paddingRight) + Math.max(0, bar)}px`;
    mirror.scrollTop = ta.scrollTop;
  });

  // "/휴" 처럼 / 로 시작하고 띄어쓰기가 없을 때만 명령 목록
  const query = text.startsWith('/') && !/\s/.test(text) ? text.slice(1) : null;
  const matches = query === null ? [] : commands.filter((c) => c.cmd.slice(1).startsWith(query) || c.label.includes(query));
  const showMenu = matches.length > 0;

  const pick = (c) => {
    setActive(0);
    if (c.insert) {
      setText(c.insert);
      return;
    }
    setText('');
    onCommand?.(c.id);
  };

  // 3. 보내는 순간 입력칸을 비우고(그동안 새로 쓰는 글은 그대로 남음), 실패하면 보낸 글을 되돌려 놓는다
  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setError('');
    setText('');
    const sentFiles = allowFiles ? files : [];
    if (sentFiles.length) setFiles([]);
    const result = await onSend(content, sentFiles);
    setSending(false);
    if (!result.ok) {
      if (sentFiles.length) setFiles((now) => (now.length ? now : sentFiles));
      setError(result.message);
      setText((typed) => (typed ? typed : content)); // 그사이 새로 쓴 게 없으면 보낸 글 복구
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
        setActive((i) => (i + step + matches.length) % matches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(matches[Math.min(active, matches.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setText('');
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
        <ul className="slash-menu" role="listbox" aria-label="명령">
          {matches.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => e.preventDefault()} // 입력칸 포커스 유지
                onClick={() => pick(c)}
              >
                <span className="slash-cmd">{c.cmd}</span>
                <span className="slash-desc">{c.desc}</span>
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
        <div className={`msg-field ${mention ? 'has-mention' : ''}`}>
        {mention && (
          <div className="msg-field-mirror" ref={mirrorRef} aria-hidden="true">
            {mention[1]}
            <span className="bot-mention">@봇</span>
            {text.slice(mention[0].length)}
            {/* 마지막 줄바꿈 뒤 빈 줄도 높이를 차지하게 */}
            {'\u200b'}
          </div>
        )}
        <textarea
          ref={taRef}
          onScroll={(e) => mirrorRef.current && (mirrorRef.current.scrollTop = e.currentTarget.scrollTop)}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            // "/" 명령을 고르는 중은 대화가 아니라서 입력 중으로 치지 않음
            const value = e.target.value.trim();
            onTyping?.(value !== '' && !value.startsWith('/'));
          }}
          onKeyDown={onKeyDown}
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
