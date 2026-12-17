// 구글 연결 유지기간: 실제 migrations 를 메모리 SQLite 에 넣고 서비스 코드를 그대로 돌린다 (구글 · 실시간은 가짜)
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv } from '../src/env.js';
import { kstString } from '../src/lib/db.js';
import { getLinkDays, setLinkDays, parseLinkDays, expiryPreview, expireDue } from '../src/modules/google/google.expiry.js';
import { accessTokenFor, getAccount, getLostLink, lock, saveAccount } from '../src/modules/google/google.store.js';

const dir = new URL('../migrations/', import.meta.url);
const realFetch = globalThis.fetch;
let db, sent, calls, refreshReply;

function prepare(sql, args = []) {
  const all = () => {
    const st = db.prepare(sql);
    if (st.columns().length) return { results: st.all(...args).map((r) => ({ ...r })), meta: {} };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  return { bind: (...a) => prepare(sql, a), all: async () => all(), now: all };
}
const daysAgo = (n) => kstString(new Date(Date.now() - n * 86_400_000));
const settle = () => new Promise((r) => setTimeout(r, 50));

async function connect(id, email, days) {
  await saveAccount(id, { email, refreshToken: `refresh-${id}`, scope: 'x' });
  db.prepare('UPDATE google_accounts SET connected_at = ? WHERE user_id = ?').run(daysAgo(days), id);
}

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  for (const id of [101, 102, 103]) db.prepare("INSERT INTO users (id, username, password_hash, nickname) VALUES (?, ?, 'x', ?)").run(id, `u${id}`, `사람${id}`);
  sent = [];
  calls = [];
  refreshReply = { status: 200, body: { access_token: 'a', expires_in: 3600 } };
  setEnv({
    JWT_SECRET: 'test-secret-0123456789',
    DB: {
      prepare,
      batch: async (list) => {
        db.exec('BEGIN');
        try {
          const out = list.map((s) => s.now());
          db.exec('COMMIT');
          return out;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
    REALTIME: { idFromName: () => 1, get: () => ({ broadcast: async (to, event, data) => sent.push({ to, event, data }) }) },
  });
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: Object.fromEntries(init.body) });
    return Response.json(refreshReply.body, { status: refreshReply.status });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('일수 확인: 1~3650 정수와 무제한(null)만', () => {
  assert.equal(parseLinkDays(45), 45);
  assert.equal(parseLinkDays(null), null);
  for (const bad of [0, -1, 1.5, 3651, '30', NaN, undefined]) assert.equal(parseLinkDays(bad), undefined);
});

test('처음에는 무제한: 오래된 연결도 끊지 않음', async () => {
  await connect(101, 'a@x.com', 900);
  assert.equal(await getLinkDays(), null);
  assert.equal((await expiryPreview(null)).expiring, 0);
  assert.equal(await expireDue(), 0);
  assert.ok(await getAccount(101));
});

test('기간이 지난 사람만 끊고, 알림을 남기고, 구글 허락도 취소', async () => {
  await connect(101, 'a@x.com', 31);
  await connect(102, 'b@x.com', 29);
  assert.deepEqual(await expiryPreview(30), { connected: 2, expiring: 1, docs: 0 });
  await setLinkDays(30);
  assert.equal(await expireDue(), 1);
  await settle();
  assert.equal(await getAccount(101), null);
  assert.ok(await getAccount(102));
  assert.equal((await getLostLink(101)).reason, 'expired');
  assert.equal(await getLostLink(102), null);
  assert.deepEqual(sent, [{ to: ['user:101'], event: 'google:lost', data: { reason: 'expired' } }]);
  assert.deepEqual(calls.map((c) => c.body), [{ token: 'refresh-101' }]);
  assert.equal(await expireDue(), 0); // 두 번 돌아도 알림은 한 번
  assert.equal(sent.length, 1);
});

test('무제한으로 되돌리면 더는 끊지 않음', async () => {
  await connect(101, 'a@x.com', 31);
  await setLinkDays(30);
  await setLinkDays(7);
  assert.equal(await getLinkDays(), 7);
  await setLinkDays(null);
  assert.equal(await expireDue(), 0);
});

test('같은 구글 계정을 다른 사람이 아직 쓰면 구글 허락은 취소하지 않음', async () => {
  await connect(101, 'a@x.com', 31);
  await connect(102, 'A@x.com', 1);
  await setLinkDays(30);
  await expireDue();
  await settle();
  assert.equal(calls.length, 0);
});

test('다시 연결하면 알림이 지워지고 그날부터 새로 셈', async () => {
  await connect(101, 'a@x.com', 31);
  await setLinkDays(30);
  await expireDue();
  await saveAccount(101, { email: 'a@x.com', refreshToken: 'new', scope: 'x' });
  assert.equal(await getLostLink(101), null);
  assert.equal(await expireDue(), 0);
});

test('구글 쪽에서 끊긴 것(invalid_grant)도 알림, 잠깐 오류는 연결 유지', async () => {
  await connect(103, 'c@x.com', 1);
  refreshReply = { status: 503, body: {} };
  await assert.rejects(accessTokenFor(103), { code: 'google_refresh' });
  assert.ok(await getAccount(103));
  refreshReply = { status: 400, body: { error: 'invalid_grant' } };
  await assert.rejects(accessTokenFor(103), { code: 'google_reconnect' });
  assert.equal(await getAccount(103), null);
  assert.equal((await getLostLink(103)).reason, 'revoked');
});

test('갱신하는 사이 다시 연결했으면 새 연결은 지우지 않음', async () => {
  await connect(103, 'c@x.com', 1);
  globalThis.fetch = async () => {
    db.prepare('UPDATE google_accounts SET refresh_token = ? WHERE user_id = 103').run(await lock('newer'));
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  };
  await assert.rejects(accessTokenFor(103), { code: 'google_reconnect' });
  assert.ok(await getAccount(103));
  assert.equal(await getLostLink(103), null);
});
