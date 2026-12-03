import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 개발할 때 /api, /uploads, /ws 요청을 Worker(wrangler dev, 8787)로 넘긴다 → 브라우저 입장에선 같은 주소라 CORS 문제가 없다.
// (worker 폴더에서 npm run dev 를 먼저 켜 둔다)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787' },
      '/uploads': { target: 'http://127.0.0.1:8787' }, // 프로필 사진 (R2)
      '^/ws$': { target: 'ws://127.0.0.1:8787', ws: true }, // 실시간 (Durable Object)
    },
  },
})
