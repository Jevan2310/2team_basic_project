import { pool, NOW } from '../../lib/db.js';
import { googleError } from './google.oauth.js';
import { lock, unlock } from './google.store.js';
import { badRequest } from './google.calendar.js';

// 구글 캘린더 "주소로 연결" (보기만). 구글 콘솔 설정 없이 쓰는 방법.
// 사용자가 구글 캘린더 설정의 "iCal 형식의 비공개 주소"를 붙여 넣으면, 서버가 그 주소에서 일정 파일(.ics)을 받아 넘겨준다.
// Cloudflare 무료 요금제는 요청 하나에 CPU 10ms 라서 .ics 해석(반복 일정 펼치기 등)은 브라우저가 한다
//   (client/src/google/icalFeed.js). 서버는 주소를 숨겨 두고(잠가서 DB) 받아서 흘려보내기만.

// 서버가 사용자가 준 주소로 직접 요청을 보내므로, 구글 캘린더 주소 모양만 받는다
// (아무 주소나 받으면 서버 안쪽 주소를 찔러 보는 공격에 쓰일 수 있다 — SSRF)
const FEED_PATH = /^\/calendar\/ical\/[^/]+\/(private-[0-9a-f]{16,64}|public)\/basic\.ics$/;
const MAX_BYTES = 5 * 1024 * 1024;

export function checkFeedUrl(value) {
  let u;
  try {
    u = new URL(String(value ?? '').trim());
  } catch {
    throw badRequest('주소 모양이 아니에요. 구글 캘린더 설정의 "iCal 형식의 비공개 주소"를 그대로 붙여 넣어 주세요.');
  }
  if (u.protocol !== 'https:' || u.hostname !== 'calendar.google.com' || u.port || u.username || u.password || u.search || u.hash || !FEED_PATH.test(u.pathname)) {
    throw badRequest('구글 캘린더의 iCal 주소만 넣을 수 있어요 (https://calendar.google.com/calendar/ical/…/basic.ics).');
  }
  return u.toString();
}

// 대한민국 공휴일: 구글이 공개한 공휴일 캘린더 (대체공휴일·선거일·임시공휴일도 구글이 넣어 줌, 키 필요 없음)
// 공휴일과 기념일(어버이날 등)이 섞여 있어서, 설명(DESCRIPTION)이 "공휴일"인 것만 브라우저가 골라 쓴다
export const HOLIDAY_FEED = 'https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics';

// 주소로 요청 (넘겨주기 redirect 는 따라가지 않음)
async function request(url) {
  let res;
  try {
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Accept: 'text/calendar' } });
  } catch {
    throw googleError(502, '구글 캘린더 주소에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'google_unreachable');
  }
  if (res.status === 404 || res.status === 403 || res.status === 401) {
    throw googleError(400, '이 주소로 캘린더를 찾을 수 없어요. 구글에서 비공개 주소를 재설정했다면 새 주소를 넣어 주세요.', 'feed_not_found');
  }
  if (!res.ok) throw googleError(502, '구글 캘린더 주소에서 일정을 받지 못했어요.', 'google_failed');
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw googleError(502, '캘린더 파일이 너무 커요 (5MB 넘음).', 'feed_too_large');
  return res;
}

// 5MB 를 넘으면 중간에 끊는 흐름 (글자를 해석하지 않고 바이트 수만 셈 → CPU 거의 안 씀)
function limited(body) {
  let size = 0;
  return body.pipeThrough(
    new TransformStream({
      transform(chunk, ctrl) {
        size += chunk.byteLength;
        if (size > MAX_BYTES) ctrl.error(new Error('feed_too_large'));
        else ctrl.enqueue(chunk);
      },
    }),
  );
}

export async function getFeed(userId) {
  const [[row]] = await pool.query('SELECT url, connected_at AS connectedAt FROM calendar_feeds WHERE user_id = ?', [userId]);
  if (!row) return null;
  const url = await unlock(row.url);
  return url ? { url, connectedAt: row.connectedAt } : null;
}

// 주소 저장: 한 번 받아 보고 캘린더 파일(.ics)일 때만 저장 (앞부분만 읽어 확인)
export async function saveFeed(userId, value) {
  const url = checkFeedUrl(value);
  const res = await request(url);
  const reader = res.body.getReader();
  const { value: first } = await reader.read();
  reader.cancel().catch(() => {});
  const head = new TextDecoder().decode(first ?? new Uint8Array()).slice(0, 200);
  if (!head.replace(/^﻿/, '').trimStart().startsWith('BEGIN:VCALENDAR')) {
    throw googleError(400, '캘린더 파일(.ics)이 아니에요. 주소를 다시 확인해 주세요.', 'feed_invalid');
  }
  await pool.query(
    `INSERT INTO calendar_feeds (user_id, url) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET url = excluded.url, connected_at = ${NOW}`,
    [userId, await lock(url)],
  );
}

export async function removeFeed(userId) {
  await pool.query('DELETE FROM calendar_feeds WHERE user_id = ?', [userId]);
}

// .ics 를 받아 그대로 흘려보내는 응답 (브라우저가 해석). maxAge 초 동안은 브라우저가 다시 묻지 않게 (기본 5분)
export async function feedResponse(url, maxAge = 300) {
  const res = await request(url);
  return new Response(limited(res.body), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': `private, max-age=${maxAge}`, 'X-Content-Type-Options': 'nosniff' },
  });
}
