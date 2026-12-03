import { DurableObject } from 'cloudflare:workers';

// 실시간 서버 (자리만 먼저). 2단계에서 채운다
export class Realtime extends DurableObject {
  async fetch() {
    return new Response('realtime: not ready', { status: 501 });
  }
}
