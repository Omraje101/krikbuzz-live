import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { createServer } from '../server/app.js';
import { ensureAdmin, hashPassword, verifyPassword } from '../server/auth.js';
import { Simulator } from '../server/simulator.js';
import { memoryStore } from '../server/store/memory.js';

const jwtSecret = 'test-secret-for-unit-tests-only-0123456789';
const admin = { email: 'Boss@Example.com', password: 'admin-pass-1' };
const fanBody = { email: 'fan@example.com', password: 'fan-pass-1', name: 'Asha' };

async function start({ store = memoryStore(), ...options } = {}) {
  const app = await createServer({ store, intervalMs: 20, jwtSecret, admin, ...options });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://localhost:${app.server.address().port}`;
  const post = async (path, body, { token, headers } = {}) => {
    const res = await fetch(base + path, {
      method: 'POST', body: JSON.stringify(body ?? {}),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    });
    return [res.status, await res.json()];
  };
  const matches = async () => (await (await fetch(`${base}/api/matches`)).json()).matches;
  return { ...app, store, base, post, matches };
}
const run = (name, options, fn) => test(name, async () => {
  const app = await start(options);
  try { await fn(app); } finally { await app.close(); }
});

test('passwords are salted and hashed', async () => {
  const [a, b] = [await hashPassword('same-password'), await hashPassword('same-password')];
  assert.notEqual(a, b);
  assert.ok(!a.includes('same-password'));
  assert.equal(await verifyPassword('same-password', a), true);
  assert.equal(await verifyPassword('other-password', a), false);
});

run('signup then login, without ever returning the hash', {}, async ({ post, store }) => {
  const [status, body] = await post('/api/auth/signup', { ...fanBody, email: '  Fan@Example.COM ' });
  assert.equal(status, 201);
  assert.deepEqual(Object.keys(body), ['token', 'user']);
  assert.deepEqual(Object.keys(body.user).sort(), ['email', 'id', 'name', 'role']);
  assert.equal(body.user.email, 'fan@example.com');
  const [loginStatus, login] = await post('/api/auth/login', { email: 'FAN@example.com', password: fanBody.password });
  assert.equal(loginStatus, 200);
  assert.deepEqual(login.user, body.user);
  assert.ok(jwt.decode(login.token).exp > Date.now() / 1000);
  assert.ok(!JSON.stringify([body, login]).includes((await store.userByEmail('fan@example.com')).passwordHash));
});

run('signup always creates a fan, even when asked for an admin', {}, async ({ post }) => {
  const [, { token, user }] = await post('/api/auth/signup', { ...fanBody, role: 'admin' });
  assert.equal(user.role, 'fan');
  assert.equal((await post('/api/matches/friendly/simulate', {}, { token }))[0], 403);
});

run('bad input gives 400, including NoSQL injection', {}, async ({ post, base }) => {
  for (const bad of [{ email: { $gt: '' } }, { password: { $ne: null } }, { name: ['x'] }, { email: 'nope' },
    { email: undefined }, { password: 'short' }, { name: '  ' }, { password: 'x'.repeat(101) }]) {
    assert.equal((await post('/api/auth/signup', { ...fanBody, ...bad }))[0], 400, JSON.stringify(bad));
  }
  assert.equal((await post('/api/auth/login', { email: { $gt: '' }, password: { $gt: '' } }))[0], 400);
  const headers = { 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${base}/api/auth/login`, { method: 'POST', headers, body: '{oops' })).status, 400);
  assert.equal((await fetch(`${base}/api/auth/login`, { method: 'POST' })).status, 400);
});

run('an email can be used once, even by two signups at the same moment', {}, async ({ post }) => {
  const results = await Promise.all([post('/api/auth/signup', fanBody), post('/api/auth/signup', { ...fanBody, email: 'FAN@example.com' })]);
  assert.deepEqual(results.map((r) => r[0]).sort(), [201, 409]);
});

run('wrong email and wrong password get the same answer', {}, async ({ post }) => {
  await post('/api/auth/signup', fanBody);
  const wrongPassword = await post('/api/auth/login', { ...fanBody, password: 'wrong-pass' });
  const wrongEmail = await post('/api/auth/login', { ...fanBody, email: 'nobody@example.com' });
  assert.equal(wrongPassword[0], 401);
  assert.deepEqual(wrongPassword, wrongEmail);
});

run('failed logins are limited, also when sent all at once', {}, async ({ post }) => {
  await post('/api/auth/signup', fanBody);
  const wrong = { ...fanBody, password: 'wrong-pass' };
  const codes = (await Promise.all(Array.from({ length: 15 }, () => post('/api/auth/login', wrong)))).map((r) => r[0]);
  assert.equal(codes.filter((c) => c === 401).length, 10);
  assert.equal(codes.filter((c) => c === 429).length, 5);
  assert.equal((await post('/api/auth/login', { email: admin.email, password: admin.password }))[0], 200); // others are fine
});

run('50 signups and logins from one address all work', {}, async ({ post }) => {
  const users = Array.from({ length: 50 }, (_, i) => ({ ...fanBody, email: `fan${i}@example.com` }));
  const signups = await Promise.all(users.map((u) => post('/api/auth/signup', u)));
  const logins = await Promise.all(users.map((u) => post('/api/auth/login', u)));
  assert.ok(signups.every((r) => r[0] === 201) && logins.every((r) => r[0] === 200));
});

run('behind three proxies like Render, a made-up X-Forwarded-For does not avoid the limit', { trustProxy: 3 }, async ({ post }) => {
  const codes = [];
  for (let i = 0; i < 11; i++) {
    const headers = { 'X-Forwarded-For': `198.51.100.${i}, 203.0.113.9, 172.70.0.${i}, 10.0.0.${i}` }; // made up, caller, two changing proxies
    codes.push((await post('/api/auth/login', { email: 'x@example.com', password: 'wrong-pass' }, { headers }))[0]);
  }
  assert.equal(codes.at(-1), 429);
});

run('simulate: 401 without a valid token, 403 for a fan, 202 for the admin', {}, async ({ post, matches }) => {
  const path = '/api/matches/demo/simulate';
  assert.equal((await post(path))[0], 401);
  assert.equal((await post(path, {}, { token: 'rubbish' }))[0], 401);
  const [, { token: fan, user }] = await post('/api/auth/signup', fanBody);
  const wrongKey = jwt.sign({}, 'another-secret', { subject: user.id });
  const expired = jwt.sign({}, jwtSecret, { subject: user.id, expiresIn: -1 });
  const deletedUser = jwt.sign({}, jwtSecret, { subject: 'no-such-user' });
  for (const token of [wrongKey, expired, deletedUser]) assert.equal((await post(path, {}, { token }))[0], 401);
  assert.equal((await post(path, {}, { token: fan }))[0], 403);
  assert.equal((await post(path, {}, { token: jwt.sign({ role: 'admin' }, jwtSecret, { subject: user.id }) }))[0], 403); // role in token is ignored

  const [, { token }] = await post('/api/auth/login', admin);
  const before = (await matches())[0].lastSeq;
  const [status, body] = await post(path, {}, { token });
  assert.equal(status, 202);
  assert.match(body.message, /already live/);
  assert.ok((await matches())[0].lastSeq >= before);
  assert.equal((await post('/api/matches/nope/simulate', {}, { token }))[0], 404);
});

run('friendly plays to the end, can be started again, and never touches demo', { intervalMs: 2 }, async ({ post, matches, store, base }) => {
  const live = [];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=friendly&since=0`);
  ws.on('message', (m) => live.push(JSON.parse(m)));
  await sleep(100);
  assert.deepEqual((await matches()).map((m) => [m.id, m.status]), [['demo', 'live'], ['friendly', 'upcoming']]);
  assert.equal((await matches())[1].lastSeq, 0);

  const [, { token }] = await post('/api/auth/login', admin);
  const start = () => post('/api/matches/friendly/simulate', {}, { token });
  assert.deepEqual((await Promise.all([start(), start()])).map((r) => r[0]), [202, 202]);
  for (let i = 0; i < 200 && (await matches())[1].status !== 'finished'; i++) await sleep(50);
  assert.equal((await matches())[1].status, 'finished');
  await sleep(100);

  const friendly = await store.ballsSince('friendly', 0);
  assert.ok(friendly.at(-1).result);
  assert.deepEqual(friendly.map((b) => b.seq), friendly.map((_, i) => i + 1));
  assert.deepEqual(live.map((b) => b.seq), friendly.map((b) => b.seq));
  assert.ok(live.every((b) => b.matchId === 'friendly'));

  // Started again: a new loop, and seq carries on from the last ball.
  assert.equal((await start())[0], 202);
  assert.match((await start())[1].message, /already live/);
  await sleep(200);
  const again = await store.ballsSince('friendly', friendly.at(-1).seq);
  assert.equal(again[0].seq, friendly.at(-1).seq + 1);
  assert.equal(again[0].loop, 2);
  assert.equal(again[0].index, 0);
  assert.ok(again.every((b, i) => b.index === i)); // one timer, not two

  const demo = await store.ballsSince('demo', 0);
  assert.ok(demo.every((b, i) => b.matchId === 'demo' && b.seq === demo[0].seq + i));
  const seen = (await matches())[0].lastSeq;
  await sleep(100);
  assert.ok((await matches())[0].lastSeq > seen); // demo is still going
});

test('a started friendly carries on after a restart, an unstarted one waits', async () => {
  const store = memoryStore();
  let app = await start({ store });
  const [, { token }] = await app.post('/api/auth/login', admin);
  await app.post('/api/matches/friendly/simulate', {}, { token });
  await sleep(300);
  await app.close();
  const before = (await store.lastBall('friendly')).seq;
  app = await start({ store });
  try {
    await sleep(300);
    assert.ok((await app.matches())[1].lastSeq > before);
  } finally { await app.close(); }
});

test('a finished friendly stays finished after a restart', async () => {
  const store = memoryStore();
  const sim = new Simulator({ matchId: 'friendly', seeds: [7], store, publish() {}, repeat: false });
  for (let i = 0; i < sim.script(7).length; i++) await sim.tick();
  const app = await start({ store });
  try {
    await sleep(100);
    assert.equal((await app.matches())[1].status, 'finished');
    assert.equal((await app.matches())[1].lastSeq, sim.script(7).length);
  } finally { await app.close(); }
});

test('the admin is created once, and a fan account is never promoted', async () => {
  const store = memoryStore();
  await ensureAdmin(store, admin);
  const first = await store.userByEmail('boss@example.com');
  assert.equal(first.role, 'admin');
  await ensureAdmin(store, { ...admin, password: 'different-pass' });
  assert.deepEqual(await store.userByEmail('boss@example.com'), first);

  const other = memoryStore();
  await other.createUser({ id: '1', email: 'boss@example.com', name: 'Early', role: 'fan', passwordHash: 'x:00' });
  await ensureAdmin(other, admin);
  assert.equal((await other.userByEmail('boss@example.com')).role, 'fan');
  await assert.rejects(ensureAdmin(store, { email: 'a@b.co', password: 'short' }), /at least 8/);
});

test('production refuses to start without JWT_SECRET', () => {
  const { status, stderr } = spawnSync(process.execPath, ['server/index.js'], {
    env: { ...process.env, NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost:1', MONGODB_DB: 'x', JWT_SECRET: '' },
    encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(status, 1);
  assert.match(stderr, /JWT_SECRET is required/);
});
