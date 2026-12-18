import { perCompany } from '../../env.js';
import { pool } from '../../lib/db.js';

// 금칙어 검사 (2026-12-18) — 채팅 글을 보내거나 고칠 때 검사해서, 걸리면 보내기는 그대로 두고 기록만
//   기록: ops_chat_flags(kind = 'profanity', reason '금칙어: 낱말, …') → 관리자 대시보드 '채팅에서 확인할 것'
//   본문은 저장하지 않는다 (걸린 낱말만). 같은 메시지에 확인 전 기록이 있으면 다시 남기지 않음 (고칠 때마다 쌓이지 않게)
//   목록 = 기본 목록(아래) + 관리자가 더한 것 − 관리자가 뺀 것 (banned_words, 0025). 관리자 대시보드 '금칙어 관리'에서 바꿈

// 기본 목록: 흔한 욕설 · 비하. 너무 흔한 말(예: '새끼' → 새끼손가락)은 넣지 않는다
export const DEFAULT_WORDS = [
  '씨발', '시발', '씨바', '씨빨', '썅', 'ㅅㅂ', 'ㅆㅂ',
  '병신', '븅신', 'ㅂㅅ',
  '개새끼', '개새기', '개색기', '개쌔끼',
  '좆', '존나', 'ㅈㄴ', '지랄', 'ㅈㄹ',
  '미친놈', '미친년', '닥쳐', '엿먹어',
  'fuck', 'shit', 'bitch',
];
// 금칙어가 들어 있어도 괜찮은 말 (먼저 지우고 검사)
const EXCEPTIONS = ['시발점', '시발역'];
export const WORD_MAX = 20;
const CUSTOM_MAX = 300;

// 낱말 사이에 끼운 숫자 · 기호는 지운다 (씨1발, 씨.발 → 씨발). 띄어쓰기는 남긴다: '3시 발표'가 '시발'로 걸리지 않게
export const normalize = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\s]/gu, '');

// 글에서 걸린 낱말 목록 (중복 없이, 목록 순서대로)
export function findBanned(text, words) {
  let t = normalize(text);
  if (!t) return [];
  for (const e of EXCEPTIONS) t = t.split(e).join(' ');
  return words.filter((w) => w && t.includes(w));
}

// 쓰는 목록 — 메시지마다 DB 를 읽지 않게 1분 동안 기억 (관리자가 바꾼 것은 최대 1분 뒤에 반영)
const cache = perCompany({ at: 0, words: null }); // 회사마다 금칙어가 따로 (env.js)
const TTL_MS = 60_000;
async function activeWords() {
  const hit = cache.get();
  if (hit.words && Date.now() - hit.at < TTL_MS) return hit.words;
  const [rows] = await pool.query('SELECT word, off FROM banned_words');
  const off = new Set(rows.filter((r) => Number(r.off)).map((r) => r.word));
  const added = rows.filter((r) => !Number(r.off)).map((r) => r.word);
  const words = [...new Set([...DEFAULT_WORDS, ...added])].filter((w) => !off.has(w)).map(normalize).filter(Boolean);
  cache.set({ at: Date.now(), words });
  return words;
}

// 보낸 · 고친 글 검사 → 걸리면 기록. 실패해도 메시지 보내기에는 영향 없음
export async function flagProfanity(message) {
  try {
    if (!message || message.type !== 'text' || !message.user?.id) return;
    const hits = findBanned(message.content, await activeWords());
    if (!hits.length) return;
    const [[open]] = await pool.query("SELECT id FROM ops_chat_flags WHERE kind = 'profanity' AND message_id = ? AND state = 'new'", [message.id]);
    if (open) return;
    await pool.query("INSERT INTO ops_chat_flags (message_id, room_id, user_id, kind, reason) VALUES (?, ?, ?, 'profanity', ?)", [
      message.id,
      message.roomId,
      message.user.id,
      `금칙어: ${hits.slice(0, 5).join(', ')}`.slice(0, 200),
    ]);
  } catch (err) {
    console.warn('[profanity] 기록 실패', err.message);
  }
}

// ── 관리자 '금칙어 관리' ──
// → { words: [{ word, source: 'default' | 'custom', on }] } 기본 목록 먼저, 그다음 더한 것
export async function listWords() {
  const [rows] = await pool.query('SELECT word, off FROM banned_words ORDER BY created_at, word');
  const off = new Set(rows.filter((r) => Number(r.off)).map((r) => r.word));
  const base = DEFAULT_WORDS.map((word) => ({ word, source: 'default', on: !off.has(word) }));
  const custom = rows.filter((r) => !Number(r.off) && !DEFAULT_WORDS.includes(r.word)).map((r) => ({ word: r.word, source: 'custom', on: true }));
  return { words: [...base, ...custom] };
}

// 낱말 더하기 (기본 목록에서 뺐던 것이면 다시 켜기) → { word } 또는 { status, message }
export async function addWord(raw, adminId) {
  const word = String(raw ?? '').trim().toLowerCase();
  if (!word || !normalize(word).trim()) return { status: 400, message: '낱말을 입력해 주세요. (글자가 하나는 있어야 해요)' };
  if (word.length > WORD_MAX) return { status: 400, message: `낱말은 ${WORD_MAX}자까지예요.` };
  if (/\s/.test(word)) return { status: 400, message: '띄어쓰기 없이 한 낱말만 넣어 주세요.' };
  if (DEFAULT_WORDS.includes(word)) {
    const [res] = await pool.query('DELETE FROM banned_words WHERE word = ? AND off = 1', [word]);
    if (!res.affectedRows) return { status: 409, message: '이미 있는 낱말이에요.' };
  } else {
    const [[dup]] = await pool.query('SELECT word FROM banned_words WHERE word = ?', [word]);
    if (dup) return { status: 409, message: '이미 있는 낱말이에요.' };
    const [[cnt]] = await pool.query('SELECT COUNT(*) AS n FROM banned_words WHERE off = 0');
    if (Number(cnt.n) >= CUSTOM_MAX) return { status: 400, message: `더한 낱말은 ${CUSTOM_MAX}개까지예요.` };
    await pool.query('INSERT INTO banned_words (word, off, created_by) VALUES (?, 0, ?)', [word, adminId]);
  }
  cache.set({ at: 0, words: null });
  return { word };
}

// 낱말 빼기 (기본 목록이면 꺼 두기) → { word } 또는 { status, message }
export async function removeWord(raw, adminId) {
  const word = String(raw ?? '').trim().toLowerCase();
  if (DEFAULT_WORDS.includes(word)) {
    const [[already]] = await pool.query('SELECT word FROM banned_words WHERE word = ? AND off = 1', [word]);
    if (already) return { status: 409, message: '이미 뺀 낱말이에요.' };
    await pool.query('INSERT INTO banned_words (word, off, created_by) VALUES (?, 1, ?)', [word, adminId]);
  } else {
    const [res] = await pool.query('DELETE FROM banned_words WHERE word = ? AND off = 0', [word]);
    if (!res.affectedRows) return { status: 404, message: '없는 낱말이에요.' };
  }
  cache.set({ at: 0, words: null });
  return { word };
}
