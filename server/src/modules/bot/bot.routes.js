import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { pool } from '../../db.js';
import { config } from '../../config.js';
import { aiEnabled, getOrCreateBotRoom } from './bot.service.js';

// AI 봇 API (12단계). 질문·답은 채팅 메시지(소켓)로 오가고, 여기는 봇 방 열기·상태만
const router = Router();
router.use(requireAuth);

// GET /api/bot/status → { ai, model, files }  (AI 키가 있는지, 봇이 읽어 둔 파일 수)
router.get('/status', async (req, res) => {
  const [[row]] = await pool.query("SELECT COUNT(*) AS files FROM bot_index WHERE status = 'ok'");
  res.json({ ai: aiEnabled(), model: aiEnabled() ? config.bot.model : null, files: Number(row.files) });
});

// POST /api/bot/room → { room }  내 봇 1:1 방 (없으면 만들고 인사말)
router.post('/room', async (req, res) => {
  res.json({ room: await getOrCreateBotRoom(req.user) });
});

export default router;
