// Runs in memory, or against a real database: MONGODB_URI=... npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { Hub } from '../server/hub.js';
import { createServer } from '../server/app.js';
import { playMatch } from '../server/engine.js';
import { Simulator } from '../server/simulator.js';
import { memoryStore } from '../server/store/memory.js';
import { mongoStore } from '../server/store/mongo.js';

const uri = process.env.MONGODB_URI;
const dbName = () => 'test_' + randomUUID().slice(0, 8);
const newStore = () => (uri ? mongoStore(uri, dbName()) : memoryStore());

async function start(store, options) {
  const app = await createServer({ store, intervalMs: 40, ...options });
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
  } }, { remember: 1 }); // almost no memory, so the replay has to come from the database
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

test('quiet connections stay open longer than a proxy keeps them', async () => {
  const app = await start(await newStore());
  assert.ok(app.server.keepAliveTimeout >= 100_000 && app.server.headersTimeout > app.server.keepAliveTimeout);
  await app.close();
});

test('fans who connect get missed balls from memory, without a database query each', async () => {
  const store = await newStore();
  let app = await start(store);
  await sleep(600);
  await app.close();
  let queries = 0;
  app = await start({ ...store, ballsSince: (...a) => { queries++; return store.ballsSince(...a); } });
  try {
    await sleep(300); // the memory is filled just after the server starts to listen
    const atStart = queries;
    const fans = [0, 0, 5, 9].map((since) => fan(app.ws + `&since=${since}`));
    await sleep(300);
    for (const [i, f] of fans.entries()) {
      assert.equal(f.seqs()[0], [1, 1, 6, 10][i]); // from before the restart
      assertNoGaps(f.seqs());
    }
    const { balls } = await (await fetch(`${app.http}/api/matches/demo/balls?since=0`)).json();
    assert.deepEqual(balls.slice(0, 12), (await store.ballsSince('demo', 0)).slice(0, 12)); // same as the database
    assert.equal(queries, atStart);
  } finally { await app.close(); }
});

test('restart continues the numbering; two servers never fork the match', async () => {
  const store = await newStore();
  const seen = [[], []];
  const sims = seen.map((list) => new Simulator({ matchId: 'demo', seeds: [2, 10], store, intervalMs: 30, publish: (b) => list.push(b) }));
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
  const sim = new Simulator({ matchId: 'demo', seeds: [2], store, publish() {} });
  const n = sim.script(2).length;
  for (let i = 0; i < n * 4 + 1; i++) await sim.tick();
  const balls = await store.ballsSince('demo', 0);
  assert.equal(sim.last.loop, 5);
  assert.equal(balls[0].loop, 3);
  assertNoGaps(balls.map((b) => b.seq));
  await store.close();
});

const SEEDS = [2, 10, 16, 24, 29];
// What was bowled, without the parts that differ between two plays of the same match.
const facts = ({ type, matchId, seq, loop, seed, index, ts, ...ball }) => ball;

test('the demo rotates through five matches, then starts from the first again', async () => {
  const balls = [];
  const sim = new Simulator({ matchId: 'demo', seeds: SEEDS, store: memoryStore(), publish: (b) => balls.push(b) });
  while (sim.last?.loop !== 7) await sim.tick();
  assertNoGaps(balls.map((b) => b.seq));
  for (const [i, seed] of [...SEEDS, 2].entries()) {
    const match = balls.filter((b) => b.loop === i + 1);
    assert.ok(match.every((b) => b.seed === seed));
    assert.deepEqual(match.map(facts), playMatch(seed).balls); // each one complete and unmixed
  }
  assert.equal(sim.last.seed, 10);
});

test('a restart in the middle of any of the matches finishes that same match', async () => {
  for (const [i, seed] of SEEDS.entries()) {
    const store = memoryStore();
    const script = playMatch(seed).balls;
    await store.insertBall({ matchId: 'demo', seq: 500, loop: i + 1, seed, index: 99, ...script[99] });
    const sim = new Simulator({ matchId: 'demo', seeds: SEEDS, store, publish() {} });
    await sim.load();
    for (let n = 100; n < script.length; n++) await sim.tick();
    assert.deepEqual((await store.ballsSince('demo', 500)).map(facts), script.slice(100));
    await sim.tick();
    assert.deepEqual([sim.last.loop, sim.last.index, sim.last.seed], [i + 2, 0, SEEDS[(i + 1) % 5]]);
  }
});

test('an old last ball without a seed is finished as seed 2, whatever its loop', async () => {
  for (const loop of [1, 4]) {
    const store = memoryStore();
    const script = playMatch(2).balls;
    await store.insertBall({ matchId: 'demo', seq: 187, loop, index: 186, ...script[186] });
    const sim = new Simulator({ matchId: 'demo', seeds: SEEDS, store, publish() {} });
    await sim.load();
    for (let n = 187; n < script.length; n++) await sim.tick();
    const rest = await store.ballsSince('demo', 187);
    assert.deepEqual(rest.map(facts), script.slice(187));
    assert.ok(rest.every((b) => b.seed === 2));
    await sim.tick();
    assert.equal(sim.last.seed, SEEDS[loop % 5]);
  }
});

test('the memory never holds a ball twice, and forgets the oldest', async () => {
  const store = memoryStore();
  for (const seq of [1, 2, 3]) await store.insertBall({ matchId: 'demo', seq });
  const hub = new Hub({ store, hasMatch: () => true, remember: 3 });
  const seqs = (since) => hub.missedFromMemory('demo', since)?.map(([ball]) => ball.seq) ?? null;
  assert.equal(seqs(0), null); // nothing loaded yet
  await hub.load('demo', 2); // ball 3 was saved by another server meanwhile
  hub.publish({ matchId: 'demo', seq: 3 });
  assert.deepEqual(seqs(0), [1, 2, 3]);
  hub.publish({ matchId: 'demo', seq: 4 });
  assert.equal(seqs(0), null); // ball 1 is gone: ask the database
  assert.deepEqual([seqs(1), seqs(3), seqs(4), seqs(9)], [[2, 3, 4], [4], [], []]);
  hub.close();
});
