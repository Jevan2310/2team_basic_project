import { useCallback, useEffect, useState } from 'react';
import { socket, emitAck } from '../lib/socket.js';
import { holdFiles } from '../bot/botAttachments.js';
import { companyKey } from '../lib/company.js';

// 나만 보는 봇 질문·답 (챗봇 확장). 1:1·단체·부서방에서 🤖 를 켜고 보낸 질문
//   보내기: 소켓 bot:ask → 서버가 답을 내 탭들에만 bot:reply 로 보냄 (방 사람들에게는 안 보이고 DB 에도 안 남음)
//   기록: 이 탭의 sessionStorage 에만 (탭을 닫으면 사라짐. 오래 남기는 건 2단계 — DB 가 필요)
// entries: [{ kind: 'q', id, content, files }, { kind: 'a', id, replyTo, content, mode, sources, files, confirm, action, shareToken }]
const MAX_ENTRIES = 40;
const storageKey = (roomId) => companyKey(`teamtalk:bot-local:${roomId}`); // 회사마다 방 번호가 겹쳐서 (lib/company.js)

function load(roomId) {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(roomId)) ?? '[]');
  } catch {
    return [];
  }
}

export function useBotAssistant(roomId) {
  const [entries, setEntries] = useState(() => load(roomId));

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey(roomId), JSON.stringify(entries.slice(-MAX_ENTRIES)));
    } catch {
      // 저장 공간이 꽉 찼으면 화면에만
    }
  }, [roomId, entries]);

  useEffect(() => {
    const onReply = (reply) => {
      if (reply?.roomId !== roomId) return;
      setEntries((prev) => (prev.some((e) => e.id === reply.id) ? prev : [...prev, { kind: 'a', ...reply }].slice(-MAX_ENTRIES)));
    };
    socket.on('bot:reply', onReply);
    return () => socket.off('bot:reply', onReply);
  }, [roomId]);

  const ask = useCallback(
    async (content, files = []) => {
      if (!socket.connected) return { ok: false, message: '연결이 끊겨 있어요. 잠시 후 다시 보내 주세요.' };
      const { attachments, attachKey } = holdFiles(files);
      const requestId = `q${Date.now().toString(36)}`;
      const result = await emitAck('bot:ask', { roomId, content, attachments, attachKey, requestId });
      if (result.ok) setEntries((prev) => [...prev, { kind: 'q', id: requestId, content, files: attachments.map((a) => a.name) }].slice(-MAX_ENTRIES));
      return result;
    },
    [roomId],
  );

  const clear = useCallback(() => setEntries([]), []);
  return { entries, ask, clear };
}
