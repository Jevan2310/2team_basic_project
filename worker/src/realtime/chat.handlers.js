import { isMember, markRead, listMemberIds, findRoom } from '../modules/rooms/rooms.service.js';
import {
  saveMessage,
  saveMemberMessage, cleanMentions,
  findMessage,
  editMessage,
  deleteMessage,
  toggleReaction,
  MESSAGE_MAX_LENGTH,
  REACTION_EMOJIS,
} from '../modules/messages/messages.service.js';
import { toId } from '../lib/validate.js';
import { findFile, getContents } from '../modules/drive/drive.service.js';
import { isQuestionFor, handleQuestion, handleAgent, confirmAction, shareReply, forwardBotMessage } from '../modules/bot/bot.service.js';
import { waitUntil } from '../env.js';
import { flagProfanity } from '../modules/messages/profanity.js';
import { restoreDirectPartner, withPartner } from '../modules/rooms/direct.service.js';

// Socket.IO 때 핸들러를 그대로 옮김. socket·io 는 Realtime.js 가 같은 모양으로 만들어 넘긴다
// 방 하나 = 소켓 그룹 하나 ("room:3"). 그룹에 들어간 소켓에게만 그 방 메시지가 간다.
const roomKey = (roomId) => `room:${roomId}`;

// 업무 카드 (초안): 휴가 신청·회의실 예약·주간보고·공지를 채팅에 카드로 남긴다.
// 결재·예약 자체는 아직 화면만 있는 기능이라, 카드는 "무엇을 했는지" 기록만 한다 (metadata 에 내용).
const CARD_KINDS = { vacation: '🌴', meeting: '🏢', report: '📝', notice: '📢', approval: '✍️', request: '📨' };
function cleanCard(card) {
  if (!card || typeof card !== 'object' || !CARD_KINDS[card.kind]) return null;
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  const title = str(card.title, 60);
  if (!title) return null;
  const fields = (Array.isArray(card.fields) ? card.fields : [])
    .slice(0, 8)
    .map((f) => (Array.isArray(f) ? [str(f[0], 20), str(f[1], 200)] : null))
    .filter((f) => f && f[0] && f[1]);
  return { kind: card.kind, title, fields, note: str(card.note, 300) };
}

// ack: 화면이 emit 할 때 넘긴 콜백. 처리 결과를 그 사람에게만 돌려준다.
function reply(ack, data) {
  if (typeof ack === 'function') ack(data);
}

export function registerChatHandlers(io, socket) {
  const { user } = socket.data;

  // 수정·삭제·반응 전에 공통 확인: 있는 메시지인지, 내가 그 방 참여자인지, 바꿀 수 있는 메시지인지
  // edit: 글자를 고치는 것 (일반 글만). 삭제·반응은 파일 카드에도 됨
  async function loadChangeable(messageId, { mineOnly, edit = false }) {
    const id = toId(messageId);
    if (!id) return { error: '잘못된 메시지예요.' };
    const message = await findMessage(id);
    if (!message) return { error: '메시지를 찾을 수 없어요.' };
    if (!(await isMember(message.roomId, user.id))) return { error: '참여한 방이 아니에요.' };
    const allowed = edit ? ['text'] : ['text', 'file', 'bot', 'folder', 'card']; // 봇 답에도 반응은 남길 수 있음 (삭제는 내 글만이라 안 됨)
    if (!allowed.includes(message.type) || message.deletedAt) return { error: '이 메시지는 바꿀 수 없어요.' };
    if (mineOnly && message.user?.id !== user.id) return { error: '내가 보낸 메시지만 바꿀 수 있어요.' };
    return { message };
  }

  // 바뀐 메시지 전체를 방에 다시 보낸다 → 화면은 같은 id 를 새것으로 바꿔 끼움
  function broadcastUpdated(message, ack) {
    io.to(roomKey(message.roomId)).emit('message:updated', message);
    reply(ack, { ok: true, message });
  }

  // 내가 이 방을 messageId 까지 읽음 → 책갈피 이동 후 두 곳에 알린다
  //   방 사람들: read:update (메시지 옆 "안 읽은 사람 수" 갱신)
  //   내 모든 탭: room:read (방 목록의 안 읽은 개수 0)
  // 메시지를 보낼 때도 이걸 부른다. 예전엔 보낼 때 room:read 를 빼먹어서,
  // 다른 탭에서 답장해도 이 탭의 안 읽은 숫자가 그대로 남았다.
  async function markMineRead(roomId, messageId) {
    if (!(await markRead(roomId, user.id, messageId))) return;
    io.to(roomKey(roomId)).emit('read:update', { roomId, userId: user.id, lastReadMessageId: messageId });
    io.to(`user:${user.id}`).emit('room:read', { roomId, lastReadMessageId: messageId });
  }

  // 1:1 방에서 상대가 나가 있었으면 되돌리고, 상대 목록에 방이 다시 생기게 room:created (이름은 상대 기준 = 내 이름)
  // 알림(notify:message)보다 먼저 해야 되돌린 상대에게도 알림이 간다
  async function bringBackPartner(room, message) {
    const partnerId = await restoreDirectPartner(room, user.id, message.id);
    if (!partnerId) return;
    const [theirs] = await withPartner([room], partnerId);
    io.to(`user:${partnerId}`).emit('room:created', { ...theirs, memberCount: 2 });
  }

  // 새 메시지를 방에 알리기: 방 전체에 message:new, 보낸 사람 읽음, 다른 참여자에게 알림
  const FORWARDABLE = new Set(['text', 'file', 'folder', 'card']); // 전달할 수 있는 종류 (+ bot 은 따로)
  async function announce(roomId, message, ack) {
    io.to(roomKey(roomId)).emit('message:new', message);
    reply(ack, { ok: true, message });
    await markMineRead(roomId, message.id);
    const room = await findRoom(roomId);
    await bringBackPartner(room, message);
    const others = (await listMemberIds(roomId)).filter((uid) => uid !== user.id).map((uid) => `user:${uid}`);
    if (others.length) io.to(others).emit('notify:message', { roomId, roomName: room.name, message });
  }

  // 방 화면을 열 때: 참여자인지 확인하고 소켓 그룹에 넣기
  socket.on('room:join', async ({ roomId } = {}, ack) => {
    try {
      const id = toId(roomId);
      if (!id || !(await isMember(id, user.id))) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      socket.join(roomKey(id));
      // 확인과 들어가기 사이에 "나가기"가 끝났을 수 있다 → 한 번 더 확인하고 아니면 다시 뺀다 (나간 방 메시지를 계속 받는 것 방지)
      if (!(await isMember(id, user.id))) {
        socket.leave(roomKey(id));
        return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      }
      reply(ack, { ok: true });
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '서버 오류가 났어요.' });
    }
  });

  // 읽음: 화면에 보인 마지막 메시지 id → 책갈피 이동 → 방 사람들에게 숫자 갱신, 내 다른 탭에는 안 읽은 개수 0
  socket.on('message:read', async ({ roomId, messageId } = {}) => {
    try {
      const id = toId(roomId);
      const msgId = toId(messageId);
      if (!id || !msgId) return;
      await markMineRead(id, msgId);
    } catch (err) {
      console.error(err);
    }
  });

  // 입력 중 표시: 화면이 글을 쓰는 동안 최대 2초에 한 번 typing:true, 다 지우거나 보내면 typing:false 를 보낸다.
  // DB 에 남기지 않고 지금 그 방을 열어 둔 사람들에게만 흘려보낸다 (자주 오는 이벤트라 DB 조회도 하지 않음).
  // 대신 room:join 으로 들어간 방(= 참여 확인을 마친 방)에서만 받는다 → 참여하지 않은 방에 "입력 중"을 띄울 수 없음.
  // 받는 쪽은 4초 동안 다음 신호가 없으면 스스로 지운다 (typing:false 를 못 받고 탭이 닫혀도 남지 않게).
  // 나 자신(내 다른 탭 포함)에게도 가지만 화면이 내 id 는 거른다.
  socket.on('typing', ({ roomId, typing } = {}) => {
    const id = toId(roomId);
    if (!id || !socket.inRoom(roomKey(id))) return;
    io.to(roomKey(id)).emit('typing:update', {
      roomId: id,
      user: { id: user.id, nickname: user.nickname },
      typing: Boolean(typing),
    });
  });

  // 방 화면을 닫을 때 (참여는 유지, 실시간 수신만 멈춤)
  socket.on('room:leave', ({ roomId } = {}) => {
    const id = toId(roomId);
    if (id) socket.leave(roomKey(id));
  });

  // 메시지 보내기: 확인 → DB 저장 → 방 전체(나 포함)에 message:new
  socket.on('message:send', async ({ roomId, content, mentions } = {}, ack) => {
    try {
      const id = toId(roomId);
      if (!id) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      const text = String(content ?? '').trim();
      if (!text) return reply(ack, { ok: false, message: '내용을 입력해 주세요.' });
      if (text.length > MESSAGE_MAX_LENGTH) return reply(ack, { ok: false, message: `메시지는 ${MESSAGE_MAX_LENGTH}자까지예요.` });
      // 참여 확인과 저장을 DB 한 번 왕복으로 (saveMemberMessage 설명 참고). 참여자가 아니면 null
      // 멘션 (2026-12-21): 입력칸에서 @로 고른 사람 id. 그 방 참여자만 저장되고, 알림은 아래 notify:message 의 metadata.mentions 로
      const message = await saveMemberMessage({ roomId: id, userId: user.id, content: text, mentions: cleanMentions(mentions, user.id) });
      if (!message) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      io.to(roomKey(id)).emit('message:new', message);
      reply(ack, { ok: true, message });
      waitUntil(flagProfanity(message)); // 금칙어는 보내기를 막지 않고 관리자 확인용으로 기록만 (2026-12-18)

      // 보낸 사람은 자기 메시지를 읽은 것 (내 다른 탭의 안 읽은 숫자도 0으로)
      await markMineRead(id, message.id);
      // 다른 참여자들에게 알림 (방 화면을 안 보고 있어도 받도록 user:N 그룹으로)
      const room = await findRoom(id);
      await bringBackPartner(room, message); // 1:1 방에서 나가 있던 상대 되돌리기
      const others = (await listMemberIds(id)).filter((uid) => uid !== user.id).map((uid) => `user:${uid}`);
      if (others.length) io.to(others).emit('notify:message', { roomId: id, roomName: room.name, message });

      // 12단계 봇: 봇 방의 글 → 답은 따로 메시지로 (보낸 사람은 기다리지 않음). 다른 방은 🤖 버튼(bot:ask)으로만
      if (isQuestionFor(room)) waitUntil(handleQuestion({ room, asker: user, message }));
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '메시지를 보내지 못했어요.' });
    }
  });

  // 파일 공유 (11단계): 드라이브 파일을 카드 메시지로. 공유하는 사람이 그 파일을 볼 수 있어야 함
  // 파일 이름은 메시지에 넣지 않는다 (방 사람 모두에게 가므로) → 카드는 보는 사람마다 자기 권한으로 GET /api/drive/files/:id
  socket.on('message:share-file', async ({ roomId, fileId } = {}, ack) => {
    try {
      const id = toId(roomId);
      const fid = toId(fileId);
      if (!id || !(await isMember(id, user.id))) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      if (!fid) return reply(ack, { ok: false, message: '잘못된 파일이에요.' });
      try {
        await findFile(user, fid, 'view');
      } catch {
        return reply(ack, { ok: false, message: '볼 수 없는 파일은 공유할 수 없어요.' });
      }
      const message = await saveMessage({ roomId: id, userId: user.id, type: 'file', content: '📎 파일을 공유했어요', metadata: { fileId: fid } });
      await announce(id, message, ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '파일을 공유하지 못했어요.' });
    }
  });

  // 폴더 공유 (초안): 파일 카드와 같은 원칙 — 메시지에는 폴더 id 만, 이름·내용은 보는 사람 권한으로 다시 확인
  socket.on('message:share-folder', async ({ roomId, folderId } = {}, ack) => {
    try {
      const id = toId(roomId);
      const fid = toId(folderId);
      if (!id || !(await isMember(id, user.id))) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      if (!fid) return reply(ack, { ok: false, message: '잘못된 폴더예요.' });
      try {
        await getContents(user, fid); // 볼 수 없으면 오류
      } catch {
        return reply(ack, { ok: false, message: '볼 수 없는 폴더는 공유할 수 없어요.' });
      }
      const message = await saveMessage({ roomId: id, userId: user.id, type: 'folder', content: '📁 폴더를 공유했어요', metadata: { folderId: fid } });
      await announce(id, message, ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '폴더를 공유하지 못했어요.' });
    }
  });

  // 업무 카드 보내기 (초안): 슬래시 명령·업무 메뉴에서 만든 카드
  socket.on('message:send-card', async ({ roomId, card } = {}, ack) => {
    try {
      const id = toId(roomId);
      if (!id || !(await isMember(id, user.id))) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      const clean = cleanCard(card);
      if (!clean) return reply(ack, { ok: false, message: '카드 내용이 올바르지 않아요.' });
      const message = await saveMessage({ roomId: id, userId: user.id, type: 'card', content: `${CARD_KINDS[clean.kind]} ${clean.title}`, metadata: clean });
      await announce(id, message, ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '카드를 보내지 못했어요.' });
    }
  });

  // ── 봇 (챗봇 확장) ──
  // bot:ask: 봇에게 묻기. 봇 방이면 질문을 메시지로 저장하고 답도 메시지로 (지금과 같음),
  //          다른 방이면 나만 보는 질문 → 답은 내 탭들에만 bot:reply (DB 에 안 남음)
  // attachments: 붙인 파일의 이름·크기·형식만 (내용은 브라우저에 그대로 — 저장을 확인하면 브라우저가 기존 올리기 API 로 올림)
  socket.on('bot:ask', async ({ roomId, content, attachments, attachKey, requestId } = {}, ack) => {
    try {
      const id = toId(roomId);
      if (!id || !(await isMember(id, user.id))) return reply(ack, { ok: false, message: '참여한 방이 아니에요.' });
      const text = String(content ?? '').trim();
      if (!text) return reply(ack, { ok: false, message: '내용을 입력해 주세요.' });
      if (text.length > MESSAGE_MAX_LENGTH) return reply(ack, { ok: false, message: `메시지는 ${MESSAGE_MAX_LENGTH}자까지예요.` });
      const files = (Array.isArray(attachments) ? attachments : []).slice(0, 20).map((a) => ({
        name: String(a?.name ?? '').slice(0, 255),
        size: Math.max(0, Number(a?.size) || 0),
        type: String(a?.type ?? '').slice(0, 100),
      }));
      const key = files.length && /^[\w-]{8,64}$/.test(String(attachKey ?? '')) ? String(attachKey) : null;
      const room = await findRoom(id);
      const ctx = { room, user, attachments: key ? files : [], attachKey: key };

      if (room.type === 'bot') {
        const shown = files.length ? `${text}\n📎 ${files.map((f) => f.name).join(', ')}` : text;
        const message = await saveMessage({ roomId: id, userId: user.id, content: shown.slice(0, MESSAGE_MAX_LENGTH) });
        io.to(roomKey(id)).emit('message:new', message);
        reply(ack, { ok: true, message });
        await markMineRead(id, message.id);
        waitUntil(handleAgent({ ...ctx, persist: true, replyTo: message.id }, text));
        return;
      }
      const rid = String(requestId ?? '').slice(0, 40);
      reply(ack, { ok: true, requestId: rid });
      waitUntil(handleAgent({ ...ctx, persist: false, replyTo: rid }, text));
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '봇에게 보내지 못했어요.' });
    }
  });

  // bot:confirm: 확인 카드의 [실행] → { ok } (결과 답은 bot:reply 또는 봇 방 메시지로 따로 옴)
  socket.on('bot:confirm', async ({ token } = {}, ack) => {
    try {
      reply(ack, await confirmAction(user, token));
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '처리하지 못했어요.' });
    }
  });

  // bot:share: 나만 보는 봇 답을 그 방에 공유 → 봇 메시지로 저장 (message:new)
  socket.on('bot:share', async ({ token } = {}, ack) => {
    try {
      reply(ack, await shareReply(user, token));
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '공유하지 못했어요.' });
    }
  });

  // 메시지 전달 (2026-12-16): 내가 참여한 방의 글 · 파일 · 폴더 · 업무 카드 · AI 답을 내가 참여한 다른 방으로 (봇 방으로는 안 됨)
  //   글 · 카드: 같은 내용을 내가 보낸 글로 + metadata.forwarded(원래 쓴 사람) / 파일 · 폴더: id 만 — 받는 사람 권한으로 다시 확인
  //   AI 답(bot): forwardBotMessage — 봇 메시지로 "○○님이 전달한 AI 답" (+ 내 봇 방이면 내 질문)
  socket.on('message:forward', async ({ messageId, roomId } = {}, ack) => {
    try {
      const mid = toId(messageId);
      const to = toId(roomId);
      if (!mid || !to) return reply(ack, { ok: false, message: '잘못된 요청이에요.' });
      const src = await findMessage(mid);
      if (!src || src.deletedAt || !(await isMember(src.roomId, user.id))) return reply(ack, { ok: false, message: '전달할 수 없는 메시지예요.' });
      if (src.roomId === to) return reply(ack, { ok: false, message: '같은 방이에요.' });
      const target = await findRoom(to);
      if (!target || target.type === 'bot' || !(await isMember(to, user.id))) return reply(ack, { ok: false, message: '참여한 채팅방에만 전달할 수 있어요.' });
      // 어디서 온 글인지 (받는 방에 보임): 단체방 "#이름" · 부서방 "○○팀 부서방" · 1:1 은 상대 이름 없이 "1:1 대화" · 봇 방 "AI 대화"
      const srcRoom = await findRoom(src.roomId);
      const fromRoom = { group: `#${String(srcRoom?.name ?? '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')}`, department: `${srcRoom?.name ?? ''} 부서방`, direct: '1:1 대화', bot: 'AI 대화' }[srcRoom?.type] ?? '다른 방';
      if (src.type === 'bot') {
        const result = await forwardBotMessage(user, src, target, fromRoom);
        return reply(ack, result.ok ? { ok: true } : result);
      }
      if (!FORWARDABLE.has(src.type)) return reply(ack, { ok: false, message: '이 메시지는 전달할 수 없어요.' });
      const meta = typeof src.metadata === 'string' ? JSON.parse(src.metadata) : (src.metadata ?? {});
      const message = await saveMessage({
        roomId: to,
        userId: user.id,
        type: src.type,
        content: src.content,
        metadata: { ...meta, forwarded: { from: src.user?.nickname ?? '알 수 없음', room: fromRoom } },
      });
      await announce(to, message, ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '전달하지 못했어요.' });
    }
  });

  // 메시지 수정 (내 글만)
  socket.on('message:edit', async ({ messageId, content } = {}, ack) => {
    try {
      const text = String(content ?? '').trim();
      if (!text) return reply(ack, { ok: false, message: '내용을 입력해 주세요.' });
      if (text.length > MESSAGE_MAX_LENGTH) return reply(ack, { ok: false, message: `메시지는 ${MESSAGE_MAX_LENGTH}자까지예요.` });
      const { message, error } = await loadChangeable(messageId, { mineOnly: true, edit: true });
      if (error) return reply(ack, { ok: false, message: error });
      if (text === message.content) return reply(ack, { ok: true, message }); // 바뀐 게 없으면 그대로
      const edited = await editMessage(message.id, text);
      broadcastUpdated(edited, ack);
      waitUntil(flagProfanity(edited)); // 고친 글도 금칙어 검사 (기록만)
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '수정하지 못했어요.' });
    }
  });

  // 메시지 삭제 (내 글만). 자리는 남고 "삭제된 메시지예요"로 보인다
  socket.on('message:delete', async ({ messageId } = {}, ack) => {
    try {
      const { message, error } = await loadChangeable(messageId, { mineOnly: true });
      if (error) return reply(ack, { ok: false, message: error });
      broadcastUpdated(await deleteMessage(message.id), ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '삭제하지 못했어요.' });
    }
  });

  // 반응 누르기/취소 (방 참여자 누구나)
  socket.on('reaction:toggle', async ({ messageId, emoji } = {}, ack) => {
    try {
      if (!REACTION_EMOJIS.includes(emoji)) return reply(ack, { ok: false, message: '쓸 수 없는 반응이에요.' });
      const { message, error } = await loadChangeable(messageId, { mineOnly: false });
      if (error) return reply(ack, { ok: false, message: error });
      broadcastUpdated(await toggleReaction(message.id, user.id, emoji), ack);
    } catch (err) {
      console.error(err);
      reply(ack, { ok: false, message: '반응을 남기지 못했어요.' });
    }
  });
}
