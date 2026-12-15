// 가입 동의 기록 (2026-12-15) — 0016 user_consents
import { pool, batch } from '../../lib/db.js';
import { CONSENT_ITEMS } from '../../../../shared/legal.js';

// 항목마다 한 줄씩 한 번에 저장 (batch = 하나라도 실패하면 모두 되돌림)
// agreements = { terms: true, privacy: true } (서버가 consentError 로 이미 검사한 값)
export async function recordConsents(userId, agreements, ip) {
  await batch(
    CONSENT_ITEMS.map((item) => [
      'INSERT INTO user_consents (user_id, doc, version, agreed, ip) VALUES (?, ?, ?, ?, ?)',
      [userId, item.id, item.version, agreements[item.id] === true ? 1 : 0, ip ?? null],
    ]),
  );
}

// 동의 저장에 실패한 가입을 되돌릴 때 (auth.service.js 의 createUser 는 그대로 두고, 방금 만든 사용자만 지운다)
export async function removeJustCreatedUser(userId) {
  await pool.query('DELETE FROM users WHERE id = ?', [userId]);
}
