import { Hono } from 'hono';
import { pool } from '../../lib/db.js';

const router = new Hono();

// GET /api/health — 서버와 DB 가 살아 있는지 (오류 내용은 밖으로 안 보냄)
router.get('/', async (c) => {
  try {
    const [rows] = await pool.query('SELECT COUNT(*) AS rooms FROM rooms');
    return c.json({ ok: true, db: true, rooms: rows[0].rooms, time: new Date().toISOString() });
  } catch (err) {
    console.error('[health] DB 확인 실패:', err.message);
    return c.json({ ok: false, db: false, message: 'DB에 연결할 수 없어요.' }, 503);
  }
});

export default router;
