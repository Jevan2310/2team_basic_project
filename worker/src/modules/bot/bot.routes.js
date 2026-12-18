import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { pool } from '../../lib/db.js';
import { toId } from '../../lib/validate.js';
import { usageToday } from './budget.js';
import { getOrCreateBotRoom } from './bot.service.js';
import { aiEnabled, provider, modelName } from './llm.js';
import { pendingFor, saveIndex } from './indexer.js';
import { MAX_TEXT_CHARS } from './chunks.js';

// AI 봇 API (12단계). 질문·답은 채팅 메시지(실시간)로 오가고, 여기는 봇 방 열기·상태·글 받기
const router = new Hono();
router.use(requireAuth);

// GET /api/bot/status → { ai, provider, model, files, usage }
//   usage: Gemma(Workers AI) 오늘 사용량 { used, limit, exhausted } (뉴런, UTC 0시 초기화). Claude 는 null
router.get('/status', async (c) => {
  const [[row]] = await pool.query("SELECT COUNT(*) AS files FROM bot_index WHERE status = 'ok'");
  let usage = null;
  if (provider() === 'gemma') {
    const u = await usageToday().catch(() => null); // 계정 전체 사용량 (플랫폼 공용 DB, 2026-12-18)
    if (u) usage = { ...u, exhausted: u.used >= u.limit };
  }
  return c.json({ ai: aiEnabled() && !usage?.exhausted, provider: provider(), model: modelName(), files: Number(row.files), usage });
});

// POST /api/bot/room → { room }  내 봇 1:1 방 (없으면 만들고 인사말)
router.post('/room', async (c) => c.json({ room: await getOrCreateBotRoom(c.get('user')) }));

// GET /api/bot/pending → { files: [{ id, name, size, version }] }  내가 글을 뽑아 보내 줄 수 있는 파일 (편집 권한, 최대 5개)
router.get('/pending', async (c) => c.json({ files: await pendingFor(c.get('user')) }));

// PUT /api/bot/index/:fileId { version, text | null, status? } → { status, chunks }  브라우저가 뽑은 글 저장 (편집 권한)
router.put('/index/:fileId', async (c) => {
  const fileId = toId(c.req.param('fileId'));
  if (!fileId) return c.json({ message: '파일을 찾을 수 없어요.' }, 404);
  if (Number(c.req.header('Content-Length') ?? 0) > MAX_TEXT_CHARS * 4 + 1024) return c.json({ message: '글이 너무 길어요.' }, 413);
  const b = (await c.req.json().catch(() => null)) ?? {};
  if (typeof b.version !== 'string' || (b.text !== null && typeof b.text !== 'string')) return c.json({ message: '보낸 내용이 잘못됐어요.' }, 400);
  return c.json(await saveIndex(c.get('user'), fileId, { version: b.version, text: b.text, status: b.status }));
});

export default router;
