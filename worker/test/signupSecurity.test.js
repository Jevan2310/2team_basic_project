// 비밀번호 규칙 · 가입 동의 검사 (shared/, 2026-12-15) — npm test (node --test test/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPasswordRules, passwordError, PASSWORD_MIN, PASSWORD_MAX } from '../../shared/passwordPolicy.js';
import { consentError, currentConsentVersions } from '../../shared/legal.js';

const failed = (pw, ctx) => checkPasswordRules(pw, ctx).filter((r) => !r.ok).map((r) => r.id);

test('통과하는 비밀번호', () => {
  assert.equal(passwordError('blue-Sky26', { username: 'hong' }), null);
  assert.equal(passwordError('a1b2c3d4'), null); // 영문 + 숫자, 8자
  assert.equal(passwordError('푸른하늘2026'.replace('2026', '2580')), null); // 한글(특수문자로 셈) + 숫자
  assert.equal(passwordError('aab-9z8k'), null); // 2번 반복은 괜찮음
  assert.equal(passwordError('ab-1z-7xq'), null); // ab 처럼 2자 연속은 괜찮음
});

test('길이 8~20 + 지금 글자 수', () => {
  assert.equal(PASSWORD_MIN, 8);
  assert.equal(PASSWORD_MAX, 20);
  assert.deepEqual(failed('a1b2c3d'), ['length']);
  assert.deepEqual(failed('a1b2c3d4e5f6g7h8i9j0k'), ['length']); // 21자
  assert.equal(passwordError('a1b2c3d4e5f6g7h8i9j0'), null); // 20자
  assert.equal(checkPasswordRules('푸른하늘')[0].count, 4);
  assert.equal(checkPasswordRules('')[0].count, 0);
});

test('2가지 이상', () => {
  assert.deepEqual(failed('bluesKyz'), ['kinds']); // 대 · 소문자는 합쳐 한 가지
  assert.deepEqual(failed('97531864'), ['kinds']);
  assert.deepEqual(failed('!@#$%^&*'), ['kinds']);
  assert.deepEqual(failed('가나다라마바사아'), ['kinds']); // 한글만 = 특수문자 1가지
});

test('공백 금지', () => {
  assert.deepEqual(failed('blue sky26'), ['space']);
  assert.deepEqual(failed('bluesky\t26'), ['space']);
});

test('아이디 포함 금지 (대소문자 무시)', () => {
  const r = failed('Hong_gd26!', { username: 'hong_gd' });
  assert.deepEqual(r, ['pattern']);
  assert.equal(passwordError('Hong_gd26!', { username: 'hong_gd' }), '비밀번호에 아이디를 넣을 수 없어요.');
});

test('3자 이상 연속 · 반복 금지', () => {
  for (const pw of ['xabc-9z8k', 'x123-qwz8', 'xXYZ-9q8k', 'xcba-9z8k', 'x321-qwz8', 'xaaa-9z8k', 'x111-qwz8', 'xq!!!9z8k', 'AaA-9z8kq']) {
    assert.deepEqual(failed(pw), ['pattern'], pw);
  }
  assert.match(passwordError('xaaa-9z8k'), /반복/);
  assert.match(passwordError('xabc-9z8k'), /연속/);
  assert.equal(passwordError('x9ab-qz8k'), null); // 숫자 · 영문이 섞인 줄은 연속 아님
  assert.equal(passwordError('xyz'.slice(0, 2) + '-9q8kw'), null);
});

test('빈 값 · 문자열 아님', () => {
  assert.equal(passwordError(''), '비밀번호를 넣어 주세요.');
  assert.equal(passwordError(undefined), '비밀번호를 넣어 주세요.');
  assert.equal(passwordError(12345678901), '비밀번호를 넣어 주세요.');
});

test('가입 동의 검사', () => {
  const v = currentConsentVersions();
  assert.equal(consentError({ terms: true, privacy: true }, v), null);
  assert.equal(consentError({ terms: true }, v).status, 400);
  assert.equal(consentError({ terms: 'true', privacy: true }, v).status, 400); // 꼭 true 여야
  assert.equal(consentError(undefined, undefined).status, 400);
  assert.equal(consentError({ terms: true, privacy: true }, { ...v, terms: '2000-01-01' }).status, 409);
});
