// 금칙어 검사 (modules/messages/profanity.js, 2026-12-18)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBanned, normalize, DEFAULT_WORDS } from '../src/modules/messages/profanity.js';

const W = DEFAULT_WORDS.map(normalize);

test('걸리는 글', () => {
  assert.deepEqual(findBanned('아 씨발 진짜', W), ['씨발']);
  assert.deepEqual(findBanned('씨1발 병.신', W), ['씨발', '병신']); // 사이에 숫자 · 기호
  assert.deepEqual(findBanned('ㅅㅂ', W), ['ㅅㅂ']);
  assert.deepEqual(findBanned('What the FUCK', W), ['fuck']); // 대문자
});

test('걸리지 않는 글', () => {
  assert.deepEqual(findBanned('회의는 3시 발표로 시작해요', W), []); // 띄어쓰기를 넘어서 잇지 않음
  assert.deepEqual(findBanned('여기가 시발점이에요', W), []); // 예외 말
  assert.deepEqual(findBanned('새끼손가락 다쳤어요', W), []);
  assert.deepEqual(findBanned('', W), []);
  assert.deepEqual(findBanned('😀👍', W), []);
});

test('관리자가 더한 낱말', () => {
  assert.deepEqual(findBanned('그 사람 바보야', [...W, '바보']), ['바보']);
});
