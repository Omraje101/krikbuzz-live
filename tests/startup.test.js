// Starting must be quick, must never hang, and must not depend on anything that is not essential.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../server/app.js';
import { Hub } from '../server/hub.js';
import { createLlm } from '../server/llm.js';
import { createStartup } from '../server/startup.js';
import { memoryStore } from '../server/store/memory.js';

const never = () => new Promise(() => {});
const admin = { email: 'admin@example.com', password: 'long-enough-1' };

function fakeStartup(options) {
  const lines = [], exits = [];
  const startup = createStartup({ exit: (code) => exits.push(code), log: (t) => lines.push(t), error: (t) => lines.push(t), ...options });
  return { ...startup, lines, exits };
}
async function start(store, options) {
  const app = await createServer({ store, intervalMs: 40, ...options });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://localhost:${app.server.address().port}`;
  return { ...app, get: async (path) => (await fetch(base + path)).json() };
}
async function quietErrors(fn) {
  const lines = [], real = console.error;
  console.error = (...a) => lines.push(a.join(' '));
  try { await fn(); } finally { console.error = real; }
  return lines;
}

test('a slow database: the server still starts, and every step is timed', async () => {
  const store = memoryStore();
  const slow = Object.fromEntries(Object.entries(store).map(([name, fn]) => [name, async (...a) => { await sleep(150); return fn(...a); }]));
  const startup = fakeStartup();
  const app = await start(slow, { admin, step: startup.step });
  startup.done();
  try {
    assert.deepEqual(await app.get('/api/health'), { status: 'ok' });
    assert.deepEqual(startup.exits, []);
    assert.match(startup.lines.join('\n'), /admin account took \d+ ms\n.*last ball took \d+ ms\n.*listening after \d+ ms/);
  } finally { await app.close(); }
});

test('an essential step that hangs or fails stops the app and names the step', async () => {
  const hanging = fakeStartup({ stepMs: 50 });
  await assert.rejects(createServer({ store: { ...memoryStore(), userByEmail: never }, admin, step: hanging.step }));
  hanging.done();
  assert.equal(hanging.exits[0], 1);
  assert.match(hanging.lines[0], /failed at: admin account, .*no answer in 50 ms/);

  const failing = fakeStartup();
  await assert.rejects(failing.step('connect to MongoDB', async () => { throw new Error('bad mongodb+srv://me:pass@host/x here'); }));
  failing.done();
  assert.equal(failing.exits[0], 1);
  assert.doesNotMatch(failing.lines.join(), /pass/); // the connection string is never logged
});

test('a start that is too slow altogether stops the app and names the step it is in', async () => {
  const startup = fakeStartup({ totalMs: 60, stepMs: 200 });
  const step = startup.step('MongoDB indexes', never);
  await sleep(120);
  assert.deepEqual(startup.exits, [1]);
  assert.match(startup.lines[0], /over 60 ms, stuck at: MongoDB indexes/);
  await assert.rejects(step); // a real exit would have ended it by now
});

test('background work that hangs or fails does not stop the start or the match', async () => {
  const failed = async () => { throw new Error('database is away'); };
  for (const broken of [never, failed]) {
    const lines = await quietErrors(async () => {
      const app = await start({ ...memoryStore(), waitingOvers: broken, ballsSince: broken });
      try {
        await sleep(200);
        assert.deepEqual(await app.get('/api/health'), { status: 'ok' });
        assert.ok((await app.get('/api/matches')).matches[0].lastSeq >= 2); // balls are being bowled
      } finally { await app.close(); }
    });
    if (broken === failed) for (const what of [/loading old balls failed/, /scoring failed/]) assert.match(lines.join('\n'), what);
  }
});

test('the AI being down does not matter, because starting never calls it', async () => {
  let calls = 0;
  const llm = createLlm({ apiKey: 'k', fetch: () => { calls++; return never(); } });
  const app = await start(memoryStore(), { llm, admin });
  try {
    await sleep(100);
    assert.deepEqual(await app.get('/api/health'), { status: 'ok' });
    assert.equal(calls, 0);
  } finally { await app.close(); }
});

test('balls bowled while the memory is loading are kept, without a gap', async () => {
  const store = memoryStore();
  for (const seq of [1, 2, 3]) await store.insertBall({ matchId: 'demo', seq });
  const hub = new Hub({ store: { ...store, ballsSince: async (...a) => { const r = await store.ballsSince(...a); await sleep(50); return r; } }, hasMatch: () => true });
  const loading = hub.load('demo', 3);
  hub.publish({ matchId: 'demo', seq: 4 });
  assert.equal(hub.missedFromMemory('demo', 0), null); // not loaded yet: ask the database
  await loading;
  hub.publish({ matchId: 'demo', seq: 5 });
  assert.deepEqual(hub.missedFromMemory('demo', 0).map(([b]) => b.seq), [1, 2, 3, 4, 5]);
  hub.close();
});
