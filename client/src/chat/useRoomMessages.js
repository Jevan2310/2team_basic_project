import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { socket, useSocketConnected, emitAck } from '../lib/socket.js';
import { useAuth } from '../auth/useAuth.js';
import { holdFiles } from '../bot/botAttachments.js';
import { outboxKey, useOutbox, hasOutgoing, addOutgoing, patchOutgoing, removeOutgoing, confirmOutgoing, settleOutgoing, clearOutbox } from './outbox.js';

// 입력 중 표시: 2초에 한 번 "쓰는 중" 신호를 보내고, 받는 쪽은 4초 동안 다음 신호가 없으면 지운다
const TYPING_SEND_EVERY_MS = 2000;
const TYPING_SHOW_MS = 4000;
const withoutTyper = (typers, userId) => {
  if (!(userId in typers)) return typers;
  const next = { ...typers };
  delete next[userId];
  return next;
};

// 방을 옮겨 다닐 때 "불러오는 중…" 을 안 보이게, 한 번 연 방의 마지막 화면을 기억해 둔다 (방 번호 → { room, members, messages, hasMore }).
// 다시 들어오면 기억한 것을 바로 그리고, 서버에서 최신을 받아 조용히 바꿔 끼운다.
// 페이지 메모리에만 있다 (새로고침·로그아웃하면 비워짐). 너무 커지지 않게 방마다 최근 100개만
const roomCache = new Map();
const CACHE_MESSAGES = 100;
// 방 번호는 다시 쓰일 수 있다 (DB 가 지운 방의 번호를 새 방에 줌) → 지워진 방의 기억은 그 방을 보고 있지 않았어도 바로 버린다.
// 연결이 끊긴 사이 지워진 경우는 아래 "만든 시각이 다르면 기억을 버림"이 막는다
socket.on('room:deleted', ({ roomId } = {}) => roomCache.delete(roomId));

// 미리 받기: 사이드바에서 방에 마우스를 올리면 방 정보 · 최근 메시지를 받아 기억해 둔다 → 열면 "불러오는 중" 없이 바로 그림
// 이미 참여한 방만 (참여 POST 는 하지 않음, 읽기만). 이미 기억한 방 · 받는 중인 방은 건너뜀.
// 열면 위 "방 입장"이 평소처럼 최신을 받아 바꿔 끼우므로, 미리 받은 것이 조금 오래돼도 괜찮다
const prefetching = new Set();
export function prefetchRoom(token, id) {
  if (!token || !id || roomCache.has(id) || prefetching.has(id)) return;
  prefetching.add(id);
  Promise.all([api(`/rooms/${id}`, { token }), api(`/rooms/${id}/messages`, { token })])
    .then(([detail, history]) => {
      if (roomCache.has(id)) return; // 그사이 열어서 진짜 화면이 기억됨
      roomCache.set(id, { room: detail.room, members: detail.members, messages: history.messages.slice(-CACHE_MESSAGES), hasMore: history.hasMore || history.messages.length > CACHE_MESSAGES });
    })
    .catch(() => {})
    .finally(() => prefetching.delete(id));
}

// 서버 시각과 같은 모양의 "지금" ('YYYY-MM-DD HH:MM:SS', 한국 시간) — 보내는 중인 글에 잠깐 붙이는 시각
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

// 같은 id는 한 번만, id 순서대로 (소켓으로 온 것과 API로 받은 것이 겹칠 수 있음)
export function mergeMessages(...lists) {
  const byId = new Map();
  lists.flat().forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// 채팅방 하나의 데이터: 들어가기 · 최근/이전 대화 불러오기 · 실시간 듣기 · 다시 연결 · 읽음 보고 · 보내기/바꾸기.
// 화면(ChatRoom)은 이 값을 그리기만 한다. 12단계 봇 메시지도 같은 message:new 로 들어와 여기서 합쳐진다.
// onGone: 방이 없어졌을 때(404) 부를 함수 (팝업은 방 목록으로 돌아감)
// 보내기·바꾸기·불러오기는 모두 { ok, message } 를 돌려준다 (실패 안내는 화면이 정함)
export function useRoomMessages(id, { onGone }) {
  const { token, user: me } = useAuth();
  // 입력 중 이벤트에서 "나"를 거르는 데 쓰는 내 id (실시간 듣기 effect 를 다시 만들지 않으려고 ref)
  const myIdRef = useRef(me?.id);
  useEffect(() => {
    myIdRef.current = me?.id;
  }, [me?.id]);
  const connected = useSocketConnected();
  // 처음 값: 전에 열어 본 방이면 기억해 둔 화면 (부모가 방마다 key 를 바꿔 새로 만들므로 여기서 한 번만 읽음)
  const [cached] = useState(() => roomCache.get(id) ?? null);
  const cachedRef = useRef(cached); // 아래 불러오기에서 "기억이 이 방 것인지" 비교용 (처음 한 번 읽은 값 그대로)
  const [room, setRoom] = useState(cached?.room ?? null);
  const [members, setMembers] = useState(cached?.members ?? []);
  const [messages, setMessages] = useState(cached?.messages ?? []);
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? false);
  // 이 id 뒤로 온 메시지는 슬라이드 효과. 기억해 둔 화면은 이미 본 것이라 효과 없이
  const [newAfterId, setNewAfterId] = useState(cached ? (cached.messages.at(-1)?.id ?? 0) : null);
  // 들어오기 전 내 책갈피 ("여기까지 읽었어요" 선, ch3). 서버 읽음 처리(message:read)는 방 정보를 받은 뒤라 이 값은 들어오기 전 것
  // undefined = 아직 모름, null = 선 없음
  const [readAtEntry, setReadAtEntry] = useState(undefined);
  // 전송 중이거나 실패한 내 글 (outbox.js). 응답이 오면 진짜 메시지로 바뀜
  const boxKey = outboxKey(me?.id, id);
  const pending = useOutbox(boxKey);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [botTyping, setBotTyping] = useState(false); // 12단계: 봇이 답을 만드는 중
  // 입력 중인 다른 사람들: { [userId]: { nickname, until } }. until(시각)이 지나면 저절로 지운다
  const [typers, setTypers] = useState({});

  // 다시 연결됐을 때 "여기 뒤로 온 것"을 받아 오는 기준 (onConnect 안에서 최신 값을 쓰려고 ref)
  const lastIdRef = useRef(0);
  useEffect(() => {
    lastIdRef.current = messages.at(-1)?.id ?? 0;
  }, [messages]);

  // onGone 은 부모가 다시 그려질 때마다 새 함수로 올 수 있다 → ref 에 최신 것만 담아 두고 아래 "방 입장"의 조건에서는 뺀다
  // (조건에 넣으면 새 메시지가 올 때마다 방에 다시 들어가서, 남의 글 슬라이드 효과가 바로 끊기고 API 요청도 반복됨)
  const onGoneRef = useRef(onGone);
  useEffect(() => {
    onGoneRef.current = onGone;
  }, [onGone]);

  // 방에 들어오면: 참여 → (소켓 방 입장 ∥ 방 정보·참여자·최근 메시지) → 빈틈 메우기
  // 예전에는 소켓 입장이 끝나야 메시지를 불러와서, 배포 환경에서 왕복 3번을 차례로 기다렸다 (방 옮길 때 1초 넘게 "불러오는 중…").
  // 지금은 소켓 입장과 불러오기를 동시에 하고, 화면은 불러오기가 끝나는 대로 그린다.
  // 대신 "불러온 순간 ~ 소켓 입장이 끝난 순간" 사이에 온 글은 소켓으로도 API 로도 못 받았을 수 있으니
  // 소켓 입장이 끝난 뒤 마지막 글 뒤로 온 것을 한 번 더 받아 합친다 (보통은 빈 결과).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await api(`/rooms/${id}/join`, { method: 'POST', token });
        if (cancelled) return; // 그사이 다른 방으로 옮겼으면 이 방 소켓 그룹에 들어가지 않음
        const joined = socket.connected ? emitAck('room:join', { roomId: id }).catch(() => null) : Promise.resolve(null);
        const [detail, history] = await Promise.all([
          api(`/rooms/${id}`, { token }),
          api(`/rooms/${id}/messages`, { token }),
        ]);
        if (cancelled) return;
        const lastLoaded = history.messages.at(-1)?.id ?? 0;
        setRoom(detail.room);
        setMembers(detail.members);
        settleOutgoing(boxKey, history.messages, myIdRef.current); // 실패한 줄 알았는데 저장돼 있던 글
        // 받아 온 최근 대화가 기준. 기억해 둔 화면(오래됐을 수 있음)의 같은 구간은 버리고,
        // 그보다 뒤 번호(불러오는 사이 소켓으로 온 것)만 남긴다.
        // 기억해 둔 방과 만든 시각이 다르면 = 지워진 방의 번호를 새 방이 받은 것 → 기억한 글은 하나도 남기지 않음
        const before = cachedRef.current;
        const stale = before && before.room?.createdAt !== detail.room.createdAt;
        const cachedIds = stale ? new Set(before.messages.map((m) => m.id)) : null;
        if (stale) roomCache.delete(id);
        setMessages((prev) => mergeMessages(history.messages, prev.filter((m) => m.id > lastLoaded && !cachedIds?.has(m.id))));
        setNewAfterId(lastLoaded);
        setReadAtEntry(detail.members.find((m) => m.id === myIdRef.current)?.lastReadMessageId || null);
        setHasMore(history.hasMore);

        // 빈틈 메우기 (위 설명). 소켓 입장이 실패했으면 다시 연결될 때 onConnect 가 같은 일을 한다
        if (!(await joined)?.ok || cancelled) return;
        const gap = await api(`/rooms/${id}/messages?after=${lastLoaded}&limit=100`, { token }).catch(() => null);
        if (!cancelled && gap?.messages.length) setMessages((prev) => mergeMessages(prev, gap.messages));
      } catch (err) {
        if (cancelled) return;
        // 팝업이 기억하던 방이 지워졌거나 없으면 오류 화면 대신 방 목록으로
        if (err.status === 404) {
          roomCache.delete(id);
          return onGoneRef.current();
        }
        setError(err.message);
      }
    })();
    return () => {
      cancelled = true;
      socket.emit('room:leave', { roomId: id });
    };
  }, [id, token, boxKey]);

  // 실시간: 새 메시지, 메시지 변경(수정·삭제·반응), 참여자 변화, 소켓 재연결 (연결 상태 표시는 useSocketConnected)
  useEffect(() => {
    // 새 메시지든 바뀐 메시지든 같은 id 는 새것으로 바꿔 끼우면 된다
    const onNew = (message) => {
      if (message.roomId === id) setMessages((prev) => mergeMessages(prev, [message]));
    };
    // 새 메시지가 오면 그 사람의 "입력 중"은 끝난 것 (typing:false 보다 메시지가 먼저 올 수 있음)
    const onNewMessage = (message) => {
      onNew(message);
      if (message.roomId === id && message.user) setTypers((prev) => withoutTyper(prev, message.user.id));
      // 내 글이 소켓으로 먼저 도착하면 (보내기 응답보다 빠를 수 있음) 같은 내용의 임시 글 하나를 바로 치운다 → 두 번 보이지 않게 (실패로 끝난 뒤 늦게 도착해도)
      if (message.roomId === id && message.user?.id === myIdRef.current) {
        settleOutgoing(boxKey, [message], myIdRef.current);
      }
    };
    // 누가 입력 중 / 입력을 멈춤. 내 것(다른 탭에서 쓰는 중)은 보여 주지 않는다
    const onTyping = ({ roomId: changedId, user: who, typing }) => {
      if (changedId !== id || !who || who.id === myIdRef.current) return;
      setTypers((prev) =>
        typing
          ? { ...prev, [who.id]: { roomId: changedId, nickname: who.nickname, until: Date.now() + TYPING_SHOW_MS } }
          : withoutTyper(prev, who.id),
      );
    };
    const onMembers = ({ roomId: changedId, change, user: who }) => {
      if (changedId !== id) return;
      setMembers((prev) =>
        change === 'join'
          ? prev.some((m) => m.id === who.id)
            ? prev
            : [...prev, { ...who, lastReadMessageId: who.lastReadMessageId ?? 0 }] // 서버가 알려 준 실제 책갈피 (들어온 순간의 마지막 메시지)
          : prev.filter((m) => m.id !== who.id),
      );
    };
    // 누가 어디까지 읽었는지 바뀜 → 메시지 옆 숫자 다시 계산
    const onReadUpdate = ({ roomId: changedId, userId, lastReadMessageId }) => {
      if (changedId !== id) return;
      setMembers((prev) => prev.map((m) => (m.id === userId ? { ...m, lastReadMessageId } : m)));
    };
    // 끊겼다 다시 연결되면: 방에 다시 들어가고, 마지막으로 받은 메시지 "뒤로" 온 것을 빈틈없이 받아 온다
    // (예전에는 최근 50개만 받아서, 그사이 50개 넘게 오면 중간이 비었다)
    const onConnect = async () => {
      await emitAck('room:join', { roomId: id });
      api(`/rooms/${id}`, { token }).then((d) => setMembers(d.members)).catch(() => {}); // 읽음 숫자도 최신으로
      let cursor = lastIdRef.current;
      const caught = [];
      for (let page = 0; cursor && page < 10; page++) {
        const res = await api(`/rooms/${id}/messages?after=${cursor}&limit=100`, { token }).catch(() => null);
        if (!res) return;
        caught.push(...res.messages);
        if (!res.hasMore) {
          // 끊긴 사이 수정·삭제·반응도 반영되게 최근 대화도 한 번 더 받아 합친다
          const latest = await api(`/rooms/${id}/messages`, { token }).catch(() => null);
          settleOutgoing(boxKey, caught, myIdRef.current);
          setMessages((prev) => mergeMessages(prev, caught, latest?.messages ?? []));
          return;
        }
        cursor = res.messages.at(-1).id;
      }
      // 1000개 넘게 밀렸으면(또는 받은 게 없었으면) 최근 대화로 새로 시작 → 중간이 빈 채로 남지 않게
      const latest = await api(`/rooms/${id}/messages`, { token }).catch(() => null);
      if (latest) {
        settleOutgoing(boxKey, latest.messages, myIdRef.current);
        setMessages(latest.messages);
        setHasMore(latest.hasMore);
      }
    };

    // 누가 프로필(이름·부서·사진)을 바꿨으면 참여자 목록과 메시지의 보낸 사람 정보를 바꿔 끼운다
    const onUserUpdated = (changed) => {
      setMembers((prev) => prev.map((m) => (m.id === changed.id ? { ...m, ...changed } : m)));
      setMessages((prev) =>
        prev.some((m) => m.user?.id === changed.id)
          ? prev.map((m) => (m.user?.id === changed.id ? { ...m, user: { ...m.user, ...changed } } : m))
          : prev,
      );
    };

    // 봇이 답을 만드는 중 (답 메시지가 오면 서버가 false 를 보냄. 연결이 끊기면 꺼 둠)
    const onBotTyping = ({ roomId: changedId, typing }) => {
      if (changedId === id) setBotTyping(Boolean(typing));
    };
    // 만든 사람이 이 방을 삭제함 → 방 목록으로 (지운 본인은 API 응답 뒤에 화면이 직접 옮김)
    const onRoomDeleted = ({ roomId: deletedId }) => {
      if (deletedId !== id) return;
      roomCache.delete(id);
      onGoneRef.current();
    };
    const onDisconnect = () => {
      setBotTyping(false);
      setTypers({}); // 끊긴 동안의 신호는 못 받으니 비워 둔다
    };

    socket.on('message:new', onNewMessage);
    socket.on('typing:update', onTyping);
    socket.on('room:deleted', onRoomDeleted);
    socket.on('bot:typing', onBotTyping);
    socket.on('disconnect', onDisconnect);
    socket.on('user:updated', onUserUpdated);
    socket.on('message:updated', onNew);
    socket.on('room:members', onMembers);
    socket.on('read:update', onReadUpdate);
    socket.on('connect', onConnect);
    return () => {
      socket.off('message:new', onNewMessage);
      socket.off('typing:update', onTyping);
      socket.off('room:deleted', onRoomDeleted);
      socket.off('bot:typing', onBotTyping);
      socket.off('disconnect', onDisconnect);
      socket.off('user:updated', onUserUpdated);
      socket.off('message:updated', onNew);
      socket.off('room:members', onMembers);
      socket.off('read:update', onReadUpdate);
      socket.off('connect', onConnect);
    };
  }, [id, token, boxKey]);

  // 입력 중 목록이 비어 있지 않을 때만 1초마다 만료된 사람을 뺀다
  // (typing:false 를 못 받는 경우: 상대 탭이 닫힘, 연결 끊김 등)
  const hasTypers = Object.keys(typers).length > 0;
  useEffect(() => {
    if (!hasTypers) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypers((prev) => {
        const alive = Object.fromEntries(Object.entries(prev).filter(([, t]) => t.until > now));
        return Object.keys(alive).length === Object.keys(prev).length ? prev : alive;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [hasTypers]);

  // 화면에 보여 줄 이름 목록 (먼저 쓰기 시작한 순서).
  // 방을 옮긴 직후 이전 방에서 받은 것이 남아 있어도 지금 방 것만 보여 준다 (남은 건 4초 뒤 저절로 빠짐)
  const typingNames = useMemo(
    () => Object.values(typers).filter((t) => t.roomId === id).map((t) => t.nickname),
    [typers, id],
  );

  // 내가 입력 중임을 알리기. 입력칸이 바뀔 때마다 불리지만 서버로는 2초에 한 번만 보낸다.
  // hasText=false(다 지움·보냄)면 바로 멈춤 신호. 방을 떠날 때도 멈춤 신호를 보낸다.
  const typingSentRef = useRef(0); // 마지막으로 typing:true 를 보낸 시각 (0 = 지금 안 보내는 중)
  const notifyTyping = useCallback(
    (hasText) => {
      if (!socket.connected) return;
      if (hasText) {
        if (Date.now() - typingSentRef.current < TYPING_SEND_EVERY_MS) return;
        typingSentRef.current = Date.now();
        socket.emit('typing', { roomId: id, typing: true });
      } else if (typingSentRef.current) {
        typingSentRef.current = 0;
        socket.emit('typing', { roomId: id, typing: false });
      }
    },
    [id],
  );
  useEffect(
    () => () => {
      if (typingSentRef.current && socket.connected) socket.emit('typing', { roomId: id, typing: false });
      typingSentRef.current = 0;
    },
    [id],
  );

  // 읽음 처리: 화면이 보이고 있으면 마지막 메시지까지 읽었다고 서버에 알린다
  const lastId = messages.at(-1)?.id ?? null;
  const reportedRef = useRef(0);
  useEffect(() => {
    if (!lastId || !connected) return;
    const report = () => {
      if (document.visibilityState !== 'visible' || lastId <= reportedRef.current) return;
      reportedRef.current = lastId;
      socket.emit('message:read', { roomId: id, messageId: lastId });
    };
    report();
    document.addEventListener('visibilitychange', report);
    return () => document.removeEventListener('visibilitychange', report);
  }, [id, lastId, connected]);

  // 메시지별 "안 읽은 사람 수" = 보낸 사람을 뺀 참여자 중 책갈피가 그 메시지보다 앞인 사람 수
  const unreadCountOf = useMemo(() => {
    const marks = members.map((m) => ({ id: m.id, last: m.lastReadMessageId ?? 0 }));
    return (message) => marks.filter((m) => m.id !== message.user?.id && m.last < message.id).length;
  }, [members]);

  // 읽은 사람: 보낸 사람을 빼고, 책갈피가 그 메시지 이상인 사람.
  // 메시지가 온 뒤에 들어온 사람은 그 메시지를 본 게 아니므로 뺀다 (joinedAt 이 메시지보다 늦은 사람)
  const readersOf = useCallback(
    (message) => {
      const joinedBefore = (m) => !(m.joinedAt && m.joinedAt > message.createdAt);
      return members.filter(
        (m) => m.id !== message.user?.id && (m.lastReadMessageId ?? 0) >= message.id && joinedBefore(m),
      );
    },
    [members],
  );

  // 소켓으로 보내고, 성공하면 돌아온 메시지를 바로 끼운다 (다른 사람에게는 서버가 message:new·updated 로 보냄)
  const emitMessage = useCallback(async (event, data, offline = '연결이 끊겨 있어요.') => {
    if (!socket.connected) return { ok: false, message: offline };
    const result = await emitAck(event, data);
    if (result.ok) setMessages((prev) => mergeMessages(prev, [result.message]));
    return result;
  }, []);

  // 일반 글 보내기: 서버 응답을 기다리지 않고 내 화면에 먼저 흐리게 띄운다 (배포 환경은 응답까지 수백 ms 걸림).
  // 응답이 오면 임시 글을 빼고 진짜 메시지를 끼운다 (두 setState 가 같은 순간이라 화면이 깜빡이지 않음).
  // 실패하면 말풍선을 "전송 실패 · 재전송 · 삭제"로 남겨 둔다 (outbox.js). 입력칸으로 되돌리지 않으니 새로 쓰던 글과 부딪히지 않음
  const deliver = useCallback(
    async (item) => {
      const result = await emitAck('message:send', { roomId: id, content: item.content, mentions: item.metadata?.mentions ?? [] });
      if (result.ok) {
        confirmOutgoing(boxKey, item.id, result.message.id);
        setMessages((prev) => mergeMessages(prev, [result.message]));
      } else patchOutgoing(boxKey, item.id, { failed: true, reason: result.network || result.message === '메시지를 보내지 못했어요.' ? '' : result.message }); // 서버가 거절한 이유가 있으면 보여 줌 (서버 오류의 뻔한 문구는 빼고)
    },
    [id, boxKey],
  );
  // mentions (2026-12-21): 글에서 @로 부른 사람 id → 서버 저장 · 내 말풍선 강조도 바로 (metadata.mentions)
  const send = useCallback(
    async (content, mentions = []) => {
      notifyTyping(false); // 보냈으니 입력 중 끝
      const author = me && { id: me.id, nickname: me.nickname, department: me.department, role: me.role, avatarUrl: me.avatarUrl };
      await deliver(addOutgoing(boxKey, { afterId: lastIdRef.current, roomId: id, type: 'text', content, metadata: mentions.length ? { mentions } : null, createdAt: kstNow(), reactions: [], user: author }));
      return { ok: true }; // 실패해도 말풍선이 맡으므로 입력칸은 할 일 없음
    },
    [id, boxKey, notifyTyping, me, deliver],
  );
  // 재전송: 답만 못 받았고 사실은 저장된 글일 수 있다 → 보낸 뒤로 온 메시지를 먼저 받아 보고, 있으면 다시 보내지 않는다 (중복 방지)
  const resend = useCallback(
    async (item) => {
      patchOutgoing(boxKey, item.id, { failed: false, reason: '', createdAt: kstNow() });
      const recent = await Promise.race([
        api(`/rooms/${id}/messages${item.afterId ? `?after=${item.afterId}&limit=100` : ''}`, { token }).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 8000, null)), // 먹통이면 8초까지만
      ]);
      if (!recent) return patchOutgoing(boxKey, item.id, { failed: true });
      settleOutgoing(boxKey, recent.messages, me?.id);
      setMessages((prev) => mergeMessages(prev, recent.messages));
      if (hasOutgoing(boxKey, item.id)) await deliver(item);
    },
    [id, boxKey, token, me?.id, deliver],
  );
  const discard = useCallback((item) => removeOutgoing(boxKey, item.id), [boxKey]);

  // 지금 화면을 기억해 두기 (다른 방에 갔다 돌아올 때 바로 그리려고). 보내는 중인 글은 넣지 않는다
  useEffect(() => {
    if (!room) return;
    roomCache.set(id, { room, members, messages: messages.slice(-CACHE_MESSAGES), hasMore: hasMore || messages.length > CACHE_MESSAGES });
  }, [id, room, members, messages, hasMore]);
  // 방을 나가거나 삭제돼서 사라지면 기억도 지운다 (다음에 열 때 지워진 방이 잠깐 보이지 않게)
  const forget = useCallback(() => {
    roomCache.delete(id);
    clearOutbox(boxKey);
  }, [id, boxKey]);
  // 봇 방 (챗봇 확장): 질문을 bot:ask 로 (붙인 파일은 이름·크기만 서버로, 내용은 이 탭에 — bot/botAttachments.js)
  const askBot = useCallback(
    (content, files = []) => {
      const { attachments, attachKey } = holdFiles(files);
      return emitMessage('bot:ask', { roomId: id, content, attachments, attachKey }, '연결이 끊겨 있어요. 잠시 후 다시 보내 주세요.');
    },
    [id, emitMessage],
  );
  // 파일 공유 (11단계): 드라이브 파일을 카드 메시지로
  const shareFile = useCallback(
    (fileId) => emitMessage('message:share-file', { roomId: id, fileId }, '연결이 끊겨 있어요. 잠시 후 다시 해 주세요.'),
    [id, emitMessage],
  );
  // 폴더 공유 (초안): 폴더 카드. 업무 카드 (초안): 휴가·회의실·주간보고·공지
  const shareFolder = useCallback(
    (folderId) => emitMessage('message:share-folder', { roomId: id, folderId }, '연결이 끊겨 있어요. 잠시 후 다시 해 주세요.'),
    [id, emitMessage],
  );
  const sendCard = useCallback(
    (card) => emitMessage('message:send-card', { roomId: id, card }, '연결이 끊겨 있어요. 잠시 후 다시 해 주세요.'),
    [id, emitMessage],
  );
  const react = useCallback((message, emoji) => emitMessage('reaction:toggle', { messageId: message.id, emoji }), [emitMessage]);
  const remove = useCallback((message) => emitMessage('message:delete', { messageId: message.id }), [emitMessage]);
  const edit = useCallback((message, content) => emitMessage('message:edit', { messageId: message.id, content }), [emitMessage]);

  const firstId = messages[0]?.id;
  const loadOlder = useCallback(async () => {
    if (!firstId) return { ok: true };
    setLoadingOlder(true);
    try {
      const older = await api(`/rooms/${id}/messages?before=${firstId}`, { token });
      setMessages((prev) => mergeMessages(older.messages, prev));
      setHasMore(older.hasMore);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    } finally {
      setLoadingOlder(false);
    }
  }, [id, token, firstId]);

  const leave = useCallback(async () => {
    try {
      await api(`/rooms/${id}/leave`, { method: 'POST', token });
      forget();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }, [id, token, forget]);

  // 단체 채팅 초대 (참여자만. 서버도 확인함). 참여자 목록·안내 글은 소켓(room:members·message:new)으로 들어온다
  const invite = useCallback(
    async (userIds) => {
      try {
        const { invited } = await api(`/rooms/${id}/invite`, { method: 'POST', body: { userIds }, token });
        if (!invited.length) return { ok: false, message: '고른 사람이 모두 이미 참여하고 있어요.' };
        return { ok: true, invited };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    },
    [id, token],
  );

  // 단체 채팅 삭제 (만든 사람만. 서버도 확인함)
  const removeRoom = useCallback(async () => {
    try {
      await api(`/rooms/${id}`, { method: 'DELETE', token });
      forget();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }, [id, token, forget]);

  // 화면에 그릴 목록 = 받은 글 + 끝에 전송 중 · 실패한 내 글 (pending: true → 메뉴·안 읽은 숫자 없음)
  const shown = useMemo(() => (pending.length ? [...messages, ...pending] : messages), [messages, pending]);

  return {
    room,
    members,
    messages: shown,
    hasMore,
    newAfterId,
    readAtEntry,
    loadingOlder,
    error,
    connected,
    botTyping,
    typingNames,
    notifyTyping,
    unreadCountOf,
    readersOf,
    send,
    resend,
    discard,
    askBot,
    shareFile,
    shareFolder,
    sendCard,
    react,
    remove,
    edit,
    loadOlder,
    leave,
    removeRoom,
    invite,
  };
}
