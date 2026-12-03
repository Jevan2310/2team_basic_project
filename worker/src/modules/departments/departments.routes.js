import { Hono } from 'hono';
import { pool } from '../../lib/db.js';

const router = new Hono();

// GET /api/departments → { departments: [{ id, name }] }  (회원가입 화면에서도 쓰므로 로그인 없이)
router.get('/', async (c) => {
  const [rows] = await pool.query('SELECT id, name FROM departments ORDER BY sort_order, name');
  return c.json({ departments: rows });
});

export default router;
