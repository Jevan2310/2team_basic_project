import { useEffect, useRef, useState } from 'react';
import Avatar from '../users/Avatar.jsx';
import { useProfileCard } from '../users/useProfileCard.js';
import FileCard from './FileCard.jsx';
import FolderCard from './FolderCard.jsx';
import WorkCard from './WorkCard.jsx';
import BotReplyBody from './BotReplyBody.jsx';
import { botHello } from '../../../../shared/botName.js';
import { splitMentions } from './mentions.js';

// 메시지 종류(type)마다 그리는 컴포넌트를 고른다.
// 새 종류(예: 챗봇 bot, 휴가 vacation)를 추가하려면 컴포넌트를 만들고 아래 표에 한 줄 추가한다.

// 멘션 (2026-12-21): 글 속 "@이름" 을 강조. 부른 사람(metadata.mentions)의 지금 이름으로 찾는다 (나간 사람은 그냥 글자)
function MentionText({ message, ctx }) {
  const ids = message.type === 'text' ? message.metadata?.mentions : null;
  if (!ids?.length || !ctx?.nameOf) return message.content;
  const names = ids.map((id) => ctx.nameOf(id)).filter((n) => n && n !== '나간 사람');
  return splitMentions(message.content, names).map((part, i) =>
    part.mention ? (
      <b key={i} className="msg-mention">
        {part.text}
      </b>
    ) : (
      part.text
    ),
  );
}

const timeOf = (createdAt) => createdAt?.slice(11, 16) ?? ''; // "2026-11-27 13:19:58" → "13:19"

// 수정 입력칸: Enter 저장, Shift+Enter 줄바꿈, Esc 취소
function EditBox({ initial, onSave, onCancel }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    const result = await onSave(text);
    if (result.ok) return onCancel(); // 저장됐으면 수정칸 닫기
    setSaving(false);
    setError(result.message);
  };

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // 한글 조합 중 Enter 는 글자 확정용 (Safari 는 229 로 확인)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      onCancel();
    }
  };

  return (
    <div className="msg-edit">
      <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} autoFocus rows={1} />
      {error && <p className="form-error">{error}</p>}
      <div className="msg-edit-buttons">
        <button type="button" onClick={onCancel}>취소</button>
        <button type="button" className="primary" onClick={save} disabled={saving || !text.trim()}>저장</button>
      </div>
    </div>
  );
}

// 말풍선 아래 반응 칩: 👍 2 (내가 누른 건 강조). 누르면 같은 반응 추가/취소
function Reactions({ reactions, myId, nameOf, onReact }) {
  if (!reactions?.length) return null;
  return (
    <div className="msg-reactions">
      {reactions.map((r) => (
        <button
          type="button"
          key={r.emoji}
          className={`reaction ${r.userIds.includes(myId) ? 'reaction-mine' : ''}`}
          title={r.userIds.map(nameOf).join(', ')}
          onClick={() => onReact(r.emoji)}
        >
          {r.emoji} {r.userIds.length}
        </button>
      ))}
    </div>
  );
}

// 전송 중인 글의 시간 자리: 보통 0.1~0.3초면 끝나서 처음엔 시간 그대로, 1초가 넘으면 "전송 중" (평소에 글자가 깜빡이지 않게)
const SLOW_MS = 1000;
function SendingTime({ createdAt }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return <span className="msg-time">{slow ? '전송 중' : timeOf(createdAt)}</span>;
}

// 전송에 실패한 글 아래: 전송 실패 · 재전송 · 삭제
function SendFailed({ message, ctx }) {
  return (
    <div className="msg-failed" role="status">
      <span title={message.reason || '서버 응답이 없었어요'}>전송 실패{message.reason && ` (${message.reason})`}</span>
      <button type="button" onClick={() => ctx.onResend(message)} disabled={!ctx.connected} title={ctx.connected ? undefined : '연결되면 다시 보낼 수 있어요'}>재전송</button>
      <button type="button" onClick={() => ctx.onDiscard(message)}>삭제</button>
    </div>
  );
}

// body: 말풍선 안에 글 대신 그릴 것 (파일 카드 등). 없으면 글
function TextMessage({ message, mine, continued, showTime = true, unread, selected, editing, ctx, body }) {
  const deleted = Boolean(message.deletedAt);
  // 보내는 중 (서버 응답 전에 먼저 보여 준 내 글): 흐리게, 메뉴(반응·수정·삭제)는 아직 못 엶
  const pending = Boolean(message.pending);
  const failed = pending && Boolean(message.failed); // 전송 실패: 흐리지 않게 두고 아래에 재전송 · 삭제
  const sending = pending && !failed;
  const react = (emoji) => ctx.onReact(message, emoji);
  const pointerType = useRef('mouse'); // 마우스로 눌렀는지, 손가락(터치)으로 눌렀는지
  // 사진·이름을 누르면 프로필 카드 (봇·나간 사람처럼 정보가 없으면 누를 수 없음)
  const openProfile = useProfileCard();
  const canOpen = Boolean(openProfile && message.user?.id && message.user.role !== 'bot');
  const showProfile = (e) => openProfile(message.user, e.currentTarget);
  const mentionsMe = !mine && Boolean(ctx?.myId && message.metadata?.mentions?.includes(ctx.myId)); // 나를 부른 남의 글

  // 말풍선 아래에 메뉴 열기 (터치·키보드)
  const openBelow = (el) => {
    const r = el.getBoundingClientRect();
    ctx.onOpenMenu(message, { x: mine ? r.right : r.left, y: r.bottom + 4, aboveY: r.top - 4, alignRight: mine });
  };

  // PC: 우클릭한 자리에 메뉴 (키보드 메뉴 키는 좌표가 0이라 말풍선 아래에)
  const onContextMenu = (e) => {
    if (deleted || pending) return; // 지운 글·보내는 중인 글은 브라우저 기본 메뉴
    e.preventDefault();
    if (e.clientX === 0 && e.clientY === 0) return openBelow(e.currentTarget);
    ctx.onOpenMenu(message, { x: e.clientX, y: e.clientY, aboveY: e.clientY, alignRight: false });
  };

  // 휴대폰: 탭하면 메뉴 열기/닫기. 마우스 왼쪽 클릭은 글자 선택용으로 비워 둔다
  const onClick = (e) => {
    if (deleted || pending || pointerType.current === 'mouse') return;
    if (selected) return ctx.onCloseMenu();
    openBelow(e.currentTarget);
  };

  return (
    <div className={`msg ${mine ? 'msg-mine' : ''} ${continued ? 'msg-continued' : ''} ${sending ? 'msg-pending' : ''}`} aria-busy={sending || undefined}>
      {/* 왼쪽에 프로필 (이어 보낸 글은 자리만 비워 둠).
          내 글의 프로필·이름은 메인 화면(피그마 시안: 모두 왼쪽 정렬)에서만 보이고, 채팅 팝업에서는 CSS 로 숨긴다 (index.css .msg-avatar-mine) */}
      <div className={`msg-avatar ${mine ? 'msg-avatar-mine' : ''}`}>
        {!continued &&
          (canOpen ? (
            <button type="button" className="msg-avatar-btn" onClick={showProfile} title={`${message.user.nickname} 프로필 보기`} aria-haspopup="dialog">
              <Avatar user={message.user} size={ctx.avatarSize} />
            </button>
          ) : (
            <Avatar user={message.user} size={ctx.avatarSize} />
          ))}
      </div>
      <div className="msg-body">
        {!continued && (
          <div className={`msg-author ${mine ? 'msg-author-mine' : ''}`}>
            {canOpen ? (
              <button type="button" className="msg-author-btn" onClick={showProfile} aria-haspopup="dialog">
                {message.user.nickname}
              </button>
            ) : (
              ((message.user?.role === 'bot' && ctx.botName) || message.user?.nickname || '알 수 없음') // 봇은 내가 지어 준 이름 (2026-12-21)
            )}
            {message.user?.department && <small> · {message.user.department}</small>}
          </div>
        )}
        <div className="msg-row">
          {editing ? (
            <EditBox
              initial={message.content}
              onSave={(text) => ctx.onEdit(message, text)}
              onCancel={() => ctx.onStartEdit(null)}
            />
          ) : deleted ? (
            <div className="msg-bubble msg-deleted">삭제된 메시지예요.</div>
          ) : (
            <div
              className={`msg-bubble ${selected ? 'msg-selected' : ''} ${mentionsMe ? 'msg-mention-me' : ''}`}
              role="button"
              tabIndex={0}
              aria-haspopup="menu"
              aria-expanded={selected}
              title="우클릭(휴대폰은 탭)하면 반응·읽음 확인·수정·삭제"
              onPointerDown={(e) => (pointerType.current = e.pointerType)}
              onClick={onClick}
              onContextMenu={onContextMenu}
              onKeyDown={(e) => {
                if (!pending && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  if (selected) ctx.onCloseMenu();
                  else openBelow(e.currentTarget);
                }
              }}
            >
              {message.metadata?.forwarded && message.type !== 'bot' && (
                <span className="msg-forwarded">
                  ↪ 전달 · {message.metadata.forwarded.room ? `${message.metadata.forwarded.room} · ` : ''}
                  {message.metadata.forwarded.from}님 글
                </span>
              )}
              {body ?? <MentionText message={message} ctx={ctx} />}
              {message.editedAt && <span className="msg-edited"> (수정됨)</span>}
            </div>
          )}
          <span className="msg-side">
            {unread > 0 && (
              <button
                type="button"
                className="msg-unread"
                title={`${unread}명이 아직 안 읽음 — 눌러서 누가 읽었는지 보기`}
                onClick={() => ctx.onShowReaders(message)}
              >
                {unread}
              </button>
            )}
            {sending ? <SendingTime createdAt={message.createdAt} /> : showTime && <span className="msg-time">{timeOf(message.createdAt)}</span>}
          </span>
        </div>
        {failed && <SendFailed message={message} ctx={ctx} />}
        {!deleted && <Reactions reactions={message.reactions} myId={ctx.myId} nameOf={ctx.nameOf} onReact={react} />}
      </div>
    </div>
  );
}

function SystemMessage({ message }) {
  return <div className="msg-system">{message.content}</div>;
}

// 파일 카드 (11단계): 말풍선은 일반 글과 같고(메뉴·반응·읽음), 안에 카드를 그린다
function FileMessage(props) {
  return <TextMessage {...props} body={<FileCard fileId={props.message.metadata?.fileId} />} />;
}

// 폴더 카드 (초안): 파일 카드처럼 보는 사람 권한으로 확인
function FolderMessage(props) {
  return <TextMessage {...props} body={<FolderCard folderId={props.message.metadata?.folderId} />} />;
}

// 업무 카드 (초안): 슬래시 명령·업무 메뉴에서 보낸 휴가·회의실·주간보고·공지 카드
function CardMessage(props) {
  return <TextMessage {...props} body={<WorkCard card={props.message.metadata} />} />;
}

// 봇 답 (12단계 + 챗봇 확장): 답 글 + 출처·파일 카드 + 확인 카드 등 (BotReplyBody). 카드는 보는 사람 권한으로 다시 확인 (못 보면 🔒)
function BotMessage(props) {
  const { content: saved, metadata } = props.message;
  // 첫 인사는 저장된 글 대신 지금 비서 이름으로 다시 씀 (이름을 바꿔도 맞게, 2026-12-21)
  const content = metadata?.mode === 'hello' && props.ctx?.botName ? botHello(props.ctx.botName) : saved;
  return <TextMessage {...props} body={<BotReplyBody reply={{ ...(metadata ?? {}), content }} />} />;
}

const RENDERERS = {
  text: TextMessage,
  system: SystemMessage,
  file: FileMessage,
  bot: BotMessage,
  folder: FolderMessage,
  card: CardMessage,
};

// showTime: 말풍선 옆 시간을 보일지 (같은 분에 이어 보낸 글은 마지막에만 — MessageList showsTime)
// continued: 같은 사람이 이어 보낸 글이면 프로필·이름 생략 / selected: 메뉴가 열린 글
// ctx: myId, nameOf, onOpenMenu, onCloseMenu, onStartEdit, onEdit, onDelete, onReact, onShowReaders
export default function MessageItem(props) {
  const Renderer = RENDERERS[props.message.type] ?? TextMessage; // 모르는 종류는 일반 글처럼
  return <Renderer {...props} />;
}
