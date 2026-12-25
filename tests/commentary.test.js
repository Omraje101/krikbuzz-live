// The AI is always a fake here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createServer } from '../server/app.js';
import { factsOf, lineProblem, templateLine } from '../server/commentary.js';
import { playMatch } from '../server/engine.js';
import { memoryStore } from '../server/store/memory.js';

const SEEDS = [2, 10, 16, 24, 29, 7];
const quietLog = console.log, quietWarn = console.warn;
test.before(() => { console.log = () => {}; console.warn = () => {}; });
test.after(() => { console.log = quietLog; console.warn = quietWarn; });

/** An AI that writes correct lines, unless change(id, line) spoils them. */
function writer(change = (id, line) => line) {
  const scripts = SEEDS.flatMap((seed) => playMatch(seed).balls);
  const calls = [];
  return { calls, ask: async ({ data }) => {
    calls.push(data);
    return data.map(({ id, ...facts }) => {
      const ball = scripts.find((b) => JSON.stringify(factsOf(b)) === JSON.stringify(facts));
      return { id, line: change(id, templateLine(ball).replace(' to ', ' bowls to ')) };
    });
  } };
}
async function start(store, llm, options) {
  const app = await createServer({ store, llm, intervalMs: 20, commentaryPauses: { pauseMs: 5, retryPauseMs: 30 }, ...options });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://localhost:${app.server.address().port}`;
  const got = [];
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?matchId=demo&since=0');
  ws.on('message', (m) => got.push(JSON.parse(m)));
  return { ...app, got, balls: async () => (await (await fetch(`${base}/api/matches/demo/balls?since=0`)).json()).balls };
}

const ball = (change = {}) => ({
  label: '3.2', striker: 'Neel Sathe', bowler: 'Gokul Perumal', runs: { bat: 1, extra: 0, total: 1 }, extraType: null, wicket: null,
  score: { runs: 29, wickets: 1 }, ...change,
});
const four = ball({ runs: { bat: 4, extra: 0, total: 4 } });
const out = ball({ runs: { bat: 0, extra: 0, total: 0 }, wicket: { how: 'caught', player: 'Neel Sathe' } });
const wide = ball({ runs: { bat: 0, extra: 1, total: 1 }, extraType: 'wide' });

test('correct lines are accepted', () => {
  for (const [b, line] of [
    [ball(), 'Sathe takes a single off Perumal to make it 29/1.'], [ball(), 'Just 1 run for Neel Sathe at 3.2.'],
    [four, 'FOUR! Not here.'.replace('! Not here.', ' for Sathe, and Perumal has to watch it go!')], [four, 'Sathe finds the boundary against Perumal!'],
    [out, 'Perumal gets his man, Sathe is caught for 29/1.'], [ball({ runs: { bat: 0, extra: 0, total: 0 } }), 'Nothing doing for Sathe against Perumal.'], [wide, 'Perumal sends down a wide and the score is 29/1.'],
  ]) assert.equal(lineProblem(b, line), null, line);
});

test('wrong numbers, wrong names, false fours, sixes and wickets, and invented details are rejected', () => {
  for (const [b, line, why] of [
    [ball(), 'Sathe takes 2 runs off Perumal.', /number/], [ball(), 'Sathe takes two off Perumal.', /number/],
    [ball(), 'Sathe takes a single and it is 30/1.', /number/], [ball(), 'Sathe takes a single at 3.3.', /label/],
    [ball(), 'Sathe moves on to 29 against Perumal.', /number/], [ball(), 'No run for Sathe.', /number/], [ball(), 'Perumal keeps Sathe quiet.', /number/],
    [ball(), 'Perumal bowls to Sathe.', /what happened/], [four, 'Sathe takes on Perumal.', /leaves out/], [ball(), 'Perumal ends the over with a single to Sathe.', /end of the over/],
    [ball(), 'Kale takes a single off Perumal.', /name/], [ball(), 'Kohli takes a single off Perumal.', /name/],
    [ball(), 'Sathe takes a single in Mumbai.', /name/],
    [ball(), 'Sathe hits a six off Perumal!', /number|six/], [ball(), 'That is the maximum for Sathe!', /six/],
    [four, 'Sathe hits a six off Perumal!', /number|six/], [ball(), 'Sathe finds the boundary!', /boundary/],
    [ball(), 'Sathe is out to Perumal!', /wicket/], [out, 'Sathe is bowled by Perumal!', /kind of wicket/], [out, 'Perumal keeps Sathe quiet.', /kind of wicket/],
    [wide, 'Sathe takes a single off Perumal.', /extras/], [ball(), 'Perumal bowls a wide to Sathe.', /extras/],
    [ball(), 'Sathe drives Perumal for a single.', /invented/], [ball(), 'The crowd loves the single by Sathe.', /invented/],
    [ball(), 'Another single for Sathe.', /invented|name/], [ball(), 'Sathe bowls to Perumal for a single.', /swapped/],
    [ball(), 'Sathe takes a single. Perumal walks back.', /sentence/], [ball(), 'A single is taken here.', /nobody/],
    [ball(), `Sathe takes a single off Perumal ${'and it goes on '.repeat(9)}.`, /long/], [ball(), undefined, /not a line/],
  ]) assert.match(lineProblem(b, line) ?? 'accepted', why, String(line));
});

test('every template line for every ball of all six matches passes the same checks', () => {
  for (const seed of SEEDS) for (const b of playMatch(seed).balls) assert.equal(lineProblem(b, templateLine(b)), null, templateLine(b));
});

test('late lines reach the fans, replay and GET balls; later balls carry their line at once', async () => {
  const app = await start(memoryStore(), writer(), { commentaryPauses: { pauseMs: 100 } });
  try {
    await sleep(1200);
    const balls = app.got.filter((m) => m.type === 'ball');
    const late = app.got.filter((m) => m.type === 'commentary');
    assert.ok(late.length > 0 && late.length < balls.length);
    assert.deepEqual(Object.keys(late[0]).sort(), ['commentary', 'commentaryBy', 'matchId', 'seq', 'type']);
    assert.ok(balls.at(-1).commentary);
    const script = playMatch(2).balls;
    for (const b of await app.balls()) {
      assert.equal(lineProblem(script[b.index], b.commentary), null);
      assert.equal(b.commentaryBy, 'ai');
    }
  } finally { await app.close(); }
});

test('a bad line gets one more try, then a template, which is never called AI', async () => {
  const store = memoryStore();
  let spoiled = 0;
  const llm = writer((id, line) => {
    if (id === 0) return 'Kohli hits a huge six into the crowd!';           // always wrong
    if (id === 1 && spoiled++ === 0) return line.replace(/\d+\/\d+/, '99/9'); // wrong once
    return line;
  });
  const app = await start(store, llm, { intervalMs: 1e8 });
  try {
    await sleep(100);
    const saved = (await store.allCommentary()).filter((l) => l.seed === 2);
    const by = (index) => saved.find((l) => l.index === index);
    assert.deepEqual([by(0).by, by(1).by, by(2).by], ['template', 'ai', 'ai']);
    assert.equal(by(0).text, templateLine(playMatch(2).balls[0]));
    assert.deepEqual(llm.calls[1].map((b) => b.id), [0, 1]); // only the bad ones were asked again
  } finally { await app.close(); }
});

test('the job fills all six matches, goes on after a restart, and asks for nothing twice', async () => {
  const store = memoryStore(), llm = writer();
  let app = await start(store, llm, { intervalMs: 1e8 });
  await sleep(250);
  await app.close();
  const half = (await store.allCommentary()).length;
  assert.ok(half > 0 && half < 1442, `${half} lines at the restart`);
  app = await start(store, llm, { intervalMs: 1e8 });
  try {
    for (let i = 0; i < 100 && (await store.allCommentary()).length < 1442; i++) await sleep(50);
    assert.equal((await store.allCommentary()).length, 1442);
    await sleep(50);
    assert.equal(llm.calls.flat().length, 1442);
    assert.ok(llm.calls.length < 150, `${llm.calls.length} calls`);
    assert.ok(llm.calls.every((data) => data.length <= 24));
  } finally { await app.close(); }
});

test('a slow or failing AI never delays a ball', async () => {
  const slow = { ask: () => sleep(400, []) };
  const failing = { ask: async () => { throw new Error('AI is down'); } };
  await Promise.all([slow, failing].map(async (llm) => {
    const app = await start(memoryStore(), llm, { intervalMs: 50 });
    try {
      await sleep(900);
      const balls = app.got.filter((m) => m.type === 'ball');
      assert.ok(balls.length >= 12, `only ${balls.length} balls`);
      balls.forEach((b, i) => i && assert.ok(b.seq === balls[i - 1].seq + 1 && b.ts - balls[i - 1].ts < 250));
      if (llm === failing) assert.ok(balls.every((b) => !('commentary' in b)));
    } finally { await app.close(); }
  }));
});
