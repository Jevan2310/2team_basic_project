import { pool } from '../../lib/db.js';
import { getEnv } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';
import { findUserById } from '../auth/auth.service.js';
import { reserveR2Write } from '../../lib/r2Guard.js';
import { cleanContact } from './users.rules.js';

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2MB (화면에서 256px 로 줄여 보내므로 보통 50KB 이하)
const AVATAR_URL_PREFIX = '/uploads/avatars/'; // 화면이 쓰는 주소는 그대로, 내용은 R2 의 avatars/<이름>
export const AVATAR_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// 파일 앞부분(매직 넘버)으로 진짜 이미지인지 확인 (이름·Content-Type 은 속일 수 있음)
export function detectImageType(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'png';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

// 보낸 칸만 바꾼다
const CONTACT_COLUMNS = { workEmail: 'work_email', googleEmail: 'google_email', officePhone: 'office_phone', mobilePhone: 'mobile_phone' };

export async function updateProfile(userId, { nickname, department, ...rest }) {
  const sets = [];
  const values = [];
  if (nickname !== undefined) {
    sets.push('nickname = ?');
    values.push(nickname.trim());
  }
  if (department !== undefined) {
    sets.push('department = ?');
    values.push(department?.trim() || null);
  }
  for (const [key, value] of Object.entries(cleanContact(rest))) {
    sets.push(`${CONTACT_COLUMNS[key]} = ?`);
    values.push(value);
  }
  if (sets.length) await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...values, userId]);
  return findUserById(userId);
}

const r2KeyOf = (avatarUrl) => (avatarUrl?.startsWith(AVATAR_URL_PREFIX) ? `avatars/${avatarUrl.slice(AVATAR_URL_PREFIX.length).replace(/[^\w.-]/g, '')}` : null);

// 사진 주소 바꾸고 예전 사진 지우기 (UPDATE … RETURNING 이 없던 값을 돌려주지 않아서, 바꾸기 전 값을 같이 읽는다)
async function swapAvatarUrl(userId, nextUrl) {
  const [[row]] = await pool.query('SELECT avatar_url AS avatarUrl FROM users WHERE id = ?', [userId]);
  await pool.query('UPDATE users SET avatar_url = ? WHERE id = ?', [nextUrl, userId]);
  const oldKey = r2KeyOf(row?.avatarUrl);
  if (oldKey) await getEnv().FILES.delete(oldKey).catch(() => {});
}

export async function saveAvatar(user, buf, ext) {
  await reserveR2Write(0); // 사진은 이미 2MB 로 셈 → 횟수만 (lib/r2Guard.js)
  const fileName = `${user.id}-${randomHex(6)}.${ext}`; // 서버가 정한 이름 → 바뀔 때마다 주소가 달라 캐시 문제 없음
  await getEnv().FILES.put(`avatars/${fileName}`, buf, { httpMetadata: { contentType: AVATAR_TYPES[ext] } });
  await swapAvatarUrl(user.id, AVATAR_URL_PREFIX + fileName);
  return findUserById(user.id);
}

export async function clearAvatar(user) {
  await swapAvatarUrl(user.id, null);
  return findUserById(user.id);
}

// GET /uploads/avatars/<이름> → R2 에서 꺼내 주기 (nosniff: 다른 형식으로 해석 못 하게)
export async function serveAvatar(name) {
  if (!/^[\w.-]+$/.test(name)) return null;
  const obj = await getEnv().FILES.get(`avatars/${name}`);
  if (!obj) return null;
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
