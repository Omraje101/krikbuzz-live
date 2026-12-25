// The scorecard is compared with the engine, which keeps its own totals while it plays, in other code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/app.js';
import { applyDelivery, newInnings, oversText, pickDelivery, resultOf, seeded } from '../server/engine.js';
import { addToCard, newCard, scorecardOf } from '../server/scorecard.js';
import { memoryStore } from '../server/store/memory.js';
import { TEAMS } from '../server/teams.js';

const SEEDS = [2, 10, 16, 24, 29, 7];

/** Plays a match and calls check(balls so far, innings so far) after every ball. */
function play(seed, check = () => {}) {
  const random = seeded(seed), balls = [], innings = [newInnings(1, 'PUN')];
  const bowl = (s) => {
    while (!s.done) {
      balls.push({ ...applyDelivery(s, pickDelivery(random)), loop: 1, index: balls.length, seq: balls.length + 1 });
      if (s.number === 2 && s.done) balls.at(-1).result = resultOf(...innings);
      check(balls, innings);
    }
  };
  bowl(innings[0]);
  innings.push(newInnings(2, 'CHE', innings[0].runs + 1));
  bowl(innings[1]);
  return balls;
}

function assertSame(card, innings, where) {
  for (const s of innings) {
    const mine = card.innings[s.number - 1];
    assert.equal(mine.team, TEAMS[s.batting].name);
    assert.deepEqual([mine.runs, mine.wickets, mine.overs, mine.target], [s.runs, s.wickets, oversText(s.legalBalls), s.target], where);
    // Every batter, in batting order, with what the engine counted
    assert.deepEqual(mine.batters.map(({ name, runs, balls, fours, sixes, out }) => [name, { runs, balls, fours, sixes, out }]).sort(),
      Object.entries(s.batters).sort(), where);
    assert.deepEqual([...mine.batters.map((b) => b.name), ...mine.yetToBat].sort(), [...TEAMS[s.batting].players].sort());
    for (const b of mine.batters) {
      if (b.balls) assert.ok(Math.abs(b.strikeRate - (s.batters[b.name].runs / s.batters[b.name].balls) * 100) <= 0.0501, where);
      else assert.equal(b.strikeRate, null);
      assert.equal(Boolean(b.bowler), b.out !== null && b.out !== 'run out');
    }
    assert.deepEqual(mine.bowlers.map(({ name, legalBalls, runs, wickets }) => [name, { legalBalls, runs, wickets }]).sort(),
      Object.entries(s.bowlers).sort(), where);
    for (const b of mine.bowlers) {
      assert.equal(b.overs, oversText(b.legalBalls));
      if (b.legalBalls) assert.ok(Math.abs(b.economy - b.runs / (b.legalBalls / 6)) <= 0.00501, where);
      else assert.equal(b.economy, null);
    }
    // The parts add up to the total
    const { total, wides, noBalls, byes, legByes } = mine.extras;
    assert.equal(total, s.extras);
    assert.equal(wides + noBalls + byes + legByes, total);
    assert.equal(mine.batters.reduce((n, b) => n + b.runs, 0) + total, s.runs);
    assert.equal(mine.bowlers.reduce((n, b) => n + b.runs, 0) + byes + legByes, s.runs);
    assert.deepEqual(mine.fallOfWickets.map((w) => w.wicket), Array.from({ length: s.wickets }, (_, i) => i + 1));
    assert.deepEqual(mine.fallOfWickets.map((w) => w.player).sort(), Object.keys(s.batters).filter((n) => s.batters[n].out).sort());
  }
}

test('the scorecard agrees with the engine after every ball of all six matches', () => {
  let balls = 0;
  for (const seed of SEEDS) play(seed, (sofar, innings) => { balls++; assertSame(scorecardOf(sofar), innings, `seed ${seed}, ball ${sofar.length}`); });
  assert.equal(balls, 1442);
});

test('adding balls one by one on the page gives the same card as the server, also into the next match', () => {
  const first = play(2), second = play(10).map((b) => ({ ...b, loop: 2, seq: b.seq + first.length }));
  let card = scorecardOf(first.slice(0, 40));
  for (const b of first.slice(40)) card = addToCard(card, b);
  assert.deepEqual(card, scorecardOf(first));
  assert.equal(card.result, first.at(-1).result);
  for (const b of second.slice(0, 50)) card = addToCard(card, b);
  assert.deepEqual(card, scorecardOf(second.slice(0, 50)));
  assert.equal(card.loop, 2);
});

test('a missing or repeated ball never makes a wrong card, and the old card is not changed', () => {
  const balls = play(16);
  const card = scorecardOf(balls.slice(0, 20)), copy = structuredClone(card);
  assert.equal(addToCard(card, balls[25]), card);
  assert.equal(addToCard(card, balls[19]), card);
  assert.notEqual(addToCard(card, balls[20]), card);
  assert.deepEqual(card, copy);
});

test('GET /scorecard: only the match being played, an empty card before the start, 404', async () => {
  const store = memoryStore();
  const first = play(2), second = play(10).slice(0, 30).map((b) => ({ ...b, loop: 2, seq: b.seq + first.length }));
  for (const b of [...first, ...second]) await store.insertBall({ ...b, matchId: 'demo', type: 'ball', seed: b.loop === 1 ? 2 : 10 });
  const app = await createServer({ store, intervalMs: 1e8 });
  await new Promise((r) => app.server.listen(0, r));
  const get = async (id) => { const r = await fetch(`http://localhost:${app.server.address().port}/api/matches/${id}/scorecard`); return [r.status, await r.json()]; };
  try {
    assert.deepEqual(await get('demo'), [200, { scorecard: scorecardOf(second) }]);
    assert.deepEqual(await get('friendly'), [200, { scorecard: newCard() }]);
    assert.equal((await get('nope'))[0], 404);
  } finally { await app.close(); }
});
