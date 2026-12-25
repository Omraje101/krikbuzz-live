// Runs in memory, or against a real database: MONGODB_URI=... npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createServer } from '../server/app.js';
import { Simulator } from '../server/simulator.js';
import { memoryStore } from '../server/store/memory.js';
import { mongoStore } from '../server/store/mongo.js';

const uri = process.env.MONGODB_URI;
const dbName = () => 'test_' + randomUUID().slice(0, 8);
const newStore = () => (uri ? mongoStore(uri, dbName()) : memoryStore());

async function start(store, intervalMs = 40) {
  const app = await createServer({ store, intervalMs });
  await new Promise((r) => app.server.listen(0, r));
  const { port } = app.server.address();
  return { ...app, http: `http://localhost:${port}`, ws: `ws://localhost:${port}/ws?matchId=demo` };
}
function fan(url) {
  const ws = new WebSocket(url);
  const balls = [];
  ws.on('message', (m) => balls.push({ ...JSON.parse(m), gotAt: Date.now() }));
  return { ws, balls, seqs: () => balls.map((b) => b.seq) };
}
const assertNoGaps = (seqs) => seqs.forEach((s, i) => i && assert.equal(s, seqs[i - 1] + 1));

test('health, matches, balls and errors', async () => {
  const app = await start(await newStore());
  try {
    await sleep(500);
    const get = async (p) => { const r = await fetch(app.http + p); return [r.status, await r.json()]; };
    assert.deepEqual(await get('/api/health'), [200, { status: 'ok' }]);
    assert.equal((await get('/api/matches'))[1].matches[0].id, 'demo');
    const [, { balls }] = await get('/api/matches/demo/balls?since=2');
    assert.equal(balls[0].seq, 3);
    assertNoGaps(balls.map((b) => b.seq));
    assert.equal((await get('/api/matches/nope/balls'))[0], 404);
    assert.equal((await get('/api/matches/demo/balls?since=abc'))[0], 400);
  } finally { await app.close(); }
});

test('50 fans get every ball, in order, within 1 second', async () => {
  const app = await start(await newStore());
  try {
    const fans = Array.from({ length: 50 }, () => fan(app.ws + '&since=0'));
    await sleep(2000);
    const upTo = Math.min(...fans.map((f) => f.balls.length));
    assert.ok(upTo >= 10, `only ${upTo} balls`);
    for (const f of fans) {
      assert.equal(f.balls[0].seq, 1);
      assertNoGaps(f.seqs());
      assert.ok(f.balls.every((b) => b.gotAt - b.ts < 1000));
    }
  } finally { await app.close(); }
});

test('reconnect replays missed balls, even when the database is slow', async () => {
  const store = await newStore();
  const app = await start({ ...store, ballsSince: async (...a) => {
    const r = await store.ballsSince(...a); await sleep(300); return r; // balls are bowled meanwhile
  } });
  try {
    const first = fan(app.ws + '&since=0');
    await sleep(900);
    first.ws.close();
    const last = first.balls.at(-1).seq;
    await sleep(400); // offline
    const again = fan(app.ws + `&since=${last}`);
    await sleep(900);
    assert.equal(again.balls[0].seq, last + 1);
    assertNoGaps(again.seqs());
    assert.ok(again.balls.length > 12);
  } finally { await app.close(); }
});

test('restart continues the numbering; two servers never fork the match', async () => {
  const store = await newStore();
  const seen = [[], []];
  const sims = seen.map((list) => new Simulator({ matchId: 'demo', seed: 2, store, intervalMs: 30, publish: (b) => list.push(b) }));
  await sims[0].start();
  await sleep(300);
  await sims[1].start(); // second server joins midway
  await sleep(600);
  sims.forEach((s) => s.stop());
  await sleep(100);
  for (const list of seen) assertNoGaps(list.map((b) => b.seq));
  assert.ok(seen[1][0].seq > 1);
  const bySeq = new Map(seen[0].map((b) => [b.seq, b.label]));
  for (const b of seen[1]) if (bySeq.has(b.seq)) assert.equal(b.label, bySeq.get(b.seq));
  await store.close();
});

test('the match loops, and old loops are deleted', async () => {
  const store = await newStore();
  const sim = new Simulator({ matchId: 'demo', seed: 2, store, publish() {} });
  const n = sim.script.length;
  for (let i = 0; i < n * 4 + 1; i++) await sim.tick();
  const balls = await store.ballsSince('demo', 0);
  assert.equal(sim.last.loop, 5);
  assert.equal(balls[0].loop, 3);
  assertNoGaps(balls.map((b) => b.seq));
  await store.close();
});
