// 아주 단순한 "시간 창" 횟수 제한 (Worker 하나의 메모리에 둔다 → 여러 곳에서 동시에 돌면 각자 셈. 수업·시연 규모 용)
// Workers 는 요청 밖에서 타이머를 못 돌려서, 오래된 기록은 기록할 때마다 조금씩 청소한다
export function createLimiter({ windowMs, max }) {
  const hits = new Map(); // key → { count, resetAt }

  const entry = (key) => {
    const e = hits.get(key);
    if (!e || e.resetAt <= Date.now()) return null;
    return e;
  };
  const sweep = () => {
    if (hits.size < 500) return;
    const now = Date.now();
    for (const [key, e] of hits) if (e.resetAt <= now) hits.delete(key);
  };

  return {
    blockedFor(key) {
      const e = entry(key);
      return e && e.count >= max ? Math.ceil((e.resetAt - Date.now()) / 1000) : 0;
    },
    hit(key) {
      sweep();
      const e = entry(key);
      if (e) e.count += 1;
      else hits.set(key, { count: 1, resetAt: Date.now() + windowMs });
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

// 429 응답 (Hono)
export function tooMany(c, seconds, what) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  c.header('Retry-After', String(seconds));
  return c.json({ message: `${what} 시도가 너무 많아요. ${minutes}분 뒤에 다시 해 주세요.` }, 429);
}

// 접속한 곳 (Cloudflare 가 알려 주는 진짜 IP, 로컬이면 'local')
export const clientIp = (c) => c.req.header('CF-Connecting-IP') ?? 'local';
