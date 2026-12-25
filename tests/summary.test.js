// The AI is always a fake here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../server/app.js';
import { playMatch, newInnings, applyDelivery, pickDelivery, seeded } from '../server/engine.js';
import { memoryStore } from '../server/store/memory.js';
import { createSummaries, factsOf, lineProblem } from '../server/summary.js';

const SEEDS = [2, 10, 16, 24, 29, 7];
const quietLog = console.log, quietWarn = console.warn;
test.before(() => { console.log = () => {}; console.warn = () => {}; });
test.after(() => { console.log = quietLog; console.warn = quietWarn; });
const part = (seed, number) => playMatch(seed).balls.filter((b) => b.innings === number);
const lastIndex = (seed, number) => playMatch(seed).balls.findLastIndex((b) => b.innings === number);

/** An AI that writes correct lines, unless change(id, line) spoils them. */
function writer(change = (id, line) => line) {
  const calls = [];
  return { calls, ask: async ({ job, data }) => {
    if (job !== 'summary') throw new Error('not in this test');
    calls.push(data);
    return data.map(({ id, names, say, must }) => ({ id, line: change(id, `Look at ${names[0]} here, with ${[...new Set([...must.filter((m) => /\d/.test(m)), say[0]])].join(' and ')}.`) }));
  } };
}

test('the facts are right: compared with the engine in all twelve innings', () => {
  for (const seed of SEEDS) {
    const { innings } = playMatch(seed);
    for (const s of innings) {
      const [total, top, bowler, over] = factsOf(part(seed, s.number));
      assert.ok(total.say.includes(`${s.runs}/${s.wickets}`));
      const most = Math.max(...Object.values(s.batters).map((b) => b.runs));
      assert.equal(s.batters[top.names[0]].runs, most);
      assert.equal(top.say[1], `${s.batters[top.names[0]].balls} balls`);
      const wickets = Math.max(...Object.values(s.bowlers).map((b) => b.wickets));
      assert.equal(s.bowlers[bowler.names[0]].wickets, wickets);
      assert.match(bowler.say[1], new RegExp(`^${s.bowlers[bowler.names[0]].runs} runs?$`));
      // The biggest over, from the way the engine's total grows
      const random = seeded(seed), cost = {};
      const replay = [newInnings(1, 'PUN')];
      for (let i = 0; i < s.number; i++) {
        if (i === 1) replay.push(newInnings(2, 'CHE', replay[0].runs + 1));
        while (!replay[i].done) { const before = replay[i].runs, number = Math.floor(replay[i].legalBalls / 6) + 1; applyDelivery(replay[i], pickDelivery(random)); if (i === s.number - 1) cost[number] = (cost[number] ?? 0) + replay[i].runs - before; }
      }
      assert.equal(over.say[1], `${Math.max(...Object.values(cost))} runs`);
      assert.equal(`${cost[over.say[0].split(' ')[1]]} runs`, over.say[1]);
    }
  }
});

test('every template line passes the same checks as an AI line', () => {
  for (const seed of SEEDS) for (const number of [1, 2]) for (const fact of factsOf(part(seed, number))) assert.equal(lineProblem(fact, fact.plain), null, fact.plain);
});

test('wrong numbers, wrong names and invented details are rejected', () => {
  const fact = { names: ['Imran Pathare'], say: ['42 runs', '40 balls', '4 fours', '1 six'], must: ['42 runs'] };
  for (const line of ['Pathare led the way with 42 runs from 40 balls.', 'With 42 runs, including 4 fours and 1 six, Imran Pathare held it together!']) assert.equal(lineProblem(fact, line), null, line);
  for (const [line, why] of [
    ['Pathare led the way with 43 runs from 40 balls.', /number/], ['Pathare led the way with 40 runs from 42 balls.', /number/], ['Pathare made 42 runs with 4 sixes.', /number/],
    ['Pathare made 42 runs with five fours.', /number/], ['Pathare made 42 runs, 7 more than anyone.', /number/], ['Pathare made 142 runs.', /number/], ['Pathare made a fifty with 42 runs.', /number/],
    ['Kale led the way with 42 runs.', /name/], ['Kohli led the way with 42 runs.', /main fact/], ["Mumbai's Pathare made 42 runs.", /name/], ['Pathare and Kale put on 42 runs.', /name/], ['It was Pathare with 42 runs for Mumbai.', /name/],
    ['Pathare made 42 runs and won the game.', /invented/], ['Pathare thrilled the crowd with 42 runs.', /invented/], ['A record for Pathare with 42 runs.', /invented/], ['Pathare smashed 42 runs.', /invented/], ['Pathare dominated with 42 runs.', /invented/],
    ['Pathare batted well.', /main fact/], ['Somebody made 42 runs there.', /main fact/], ['Pathare made 42 runs. He was great.', /sentence/], [undefined, /not a line/],
  ]) assert.match(lineProblem(fact, line) ?? 'accepted', why, String(line));
});

test('a summary comes only with the last ball of an innings; the template says it is one', () => {
  const { forBall } = createSummaries({ store: memoryStore(), llm: null, seeds: SEEDS });
  for (const seed of SEEDS) {
    const with_ = playMatch(seed).balls.map((b, index) => forBall({ seed, index })?.summary ?? null).flatMap((s, index) => (s ? [index] : []));
    assert.deepEqual(with_, [lastIndex(seed, 1), lastIndex(seed, 2)]);
  }
  const { summary } = forBall({ seed: 2, index: lastIndex(2, 1) });
  assert.equal(summary.by, 'template');
  assert.equal(summary.highlights.length, 3);
  assert.match(summary.text, /^Pune Panthers finished on \d+\/\d+ in .+ overs\. Chennai Comets need \d+ to win\.$/);
  assert.ok(forBall({ seed: 2, index: lastIndex(2, 2) }).summary.text.endsWith(`${playMatch(2).balls.at(-1).result}.`));
});

test('written once for each seed and innings, kept after a restart; one bad line means the template stays', async () => {
  const store = memoryStore();
  const good = writer((id, line) => line);
  let s = createSummaries({ store, llm: good, seeds: SEEDS, pauseMs: 2 });
  await s.start(); await sleep(60); s.stop();
  const half = (await store.allSummaries()).length;
  assert.ok(half > 0);
  s = createSummaries({ store, llm: good, seeds: SEEDS, pauseMs: 2 });
  await s.start();
  for (let i = 0; i < 100 && (await store.allSummaries()).length < 12; i++) await sleep(20);
  await sleep(30); s.stop();
  assert.equal((await store.allSummaries()).length, 12);
  assert.equal(good.calls.length, 12); // nothing was asked twice
  assert.equal(s.forBall({ seed: 2, index: lastIndex(2, 1) }).summary.by, 'ai');

  // An old line that is no longer true is not used
  await store.saveSummary({ seed: 2, innings: 1, lines: ['Pune Panthers closed on 999/0.', 'x', 'y', 'z'] });
  const bad = writer((id, line) => (id === 'best bowler' ? 'Kohli took 9 wickets for 1 run.' : line));
  s = createSummaries({ store, llm: bad, seeds: SEEDS, pauseMs: 1 });
  await s.start(); await sleep(400); s.stop();
  assert.equal(s.forBall({ seed: 2, index: lastIndex(2, 1) }).summary.by, 'template');
  assert.ok(bad.calls.length >= 2 && bad.calls.length <= 2 * 61, `${bad.calls.length} calls`); // it gives up some day
});

test('in the running server: on the ball, in GET balls and on the scorecard, also when the AI is down', async () => {
  const app = await createServer({ store: memoryStore(), seeds: [2], intervalMs: 1, llm: { ask: async () => { throw new Error('AI is down'); } }, summaryPauses: { pauseMs: 5 } });
  await new Promise((r) => app.server.listen(0, r));
  const get = async (path) => (await fetch(`http://localhost:${app.server.address().port}/api/matches/demo/${path}`)).json();
  try {
    let balls = [];
    for (let i = 0; i < 100 && !balls.some((b) => b.summary); i++) { await sleep(100); ({ balls } = await get('balls?since=0')); }
    const ends = balls.filter((b) => b.summary);
    assert.ok(ends.length > 0 && ends.every((b) => b.inningsEnd && b.summary.by === 'template'));
    const { scorecard } = await get('scorecard');
    if (scorecard.loop === 1) assert.deepEqual(scorecard.innings[0].summary, ends[0].summary);
  } finally { await app.close(); }
});
