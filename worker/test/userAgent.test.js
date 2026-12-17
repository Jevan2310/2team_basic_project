// 로그인 기록의 기기 이름 (lib/userAgent.js, 2026-12-17)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceLabel } from '../src/lib/userAgent.js';

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
test('브라우저 · 운영체제', () => {
  assert.equal(deviceLabel(WIN), 'Chrome · Windows');
  assert.equal(deviceLabel(`${WIN} Edg/143.0.0.0`), 'Edge · Windows');
  assert.equal(deviceLabel(WIN.replace('Chrome/', 'Whale/4.0 Chrome/')), '웨일 · Windows');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari · iPhone');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 15; SM-S928N) AppleWebKit/537.36 SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36'), '삼성 인터넷 · Android');
  assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0'), 'Firefox · Mac');
});
test('모르는 값', () => {
  assert.equal(deviceLabel(''), '');
  assert.equal(deviceLabel(undefined), '');
  assert.equal(deviceLabel('curl/8.0'), '알 수 없는 기기');
});
