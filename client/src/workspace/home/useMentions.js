import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';
import { useAuth } from '../../auth/useAuth.js';

// 나를 언급한 메시지 (홈, 2026-12-21): GET /api/rooms/mentions → 최근 20개
//   나를 부른 새 글(notify:message 의 metadata.mentions)이 오면 다시 받아 온다 (지운 글은 다음에 홈을 열 때 빠짐)
//   서버는 확인 안 한 것만 보냄. 방을 읽으면 화면은 방 안 읽은 수(counts)로 바로 뺀다 (MentionMessages)
export function useMentions() {
  const { user, token } = useAuth();
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const myId = user?.id;

  useEffect(() => {
    let alive = true;
    api('/rooms/mentions', { token })
      .then((d) => {
        if (!alive) return;
        setList(d.mentions);
        setError('');
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [token, version]);

  useEffect(() => {
    const reload = () => setVersion((v) => v + 1);
    const onNotify = ({ message }) => {
      if (message?.metadata?.mentions?.includes(myId)) reload();
    };
    socket.on('notify:message', onNotify);
    return () => socket.off('notify:message', onNotify);
  }, [myId]);

  return { mentions: list, error };
}
