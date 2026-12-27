// The numbers behind the page, checked against the engine for every match the app can play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playMatch } from '../server/engine.js';
import { addToCard, newCard } from '../server/scorecard.js';
import { addToMatch, beforeMatch, dayOf, latestOvers, missedOf, momentsOf, oversOf, raceOf, runsAfter, scoringOf } from '../client/src/story.js';

const SEEDS = [2, 7, 10, 16, 24, 29];
const match = (seed, before = 0) => playMatch(seed).balls.map((b, index) => ({ ...b, index, seq: before + index + 1 }));
const sum = (list, field) => list.reduce((total, item) => total + item[field], 0);

test('balls of a match are collected; a repeated or missing ball changes nothing; a new match starts again', () => {
  const balls = match(2);
  assert.deepEqual(balls.reduce(addToMatch, null), balls);
  const three = balls.slice(0, 3);
  assert.equal(addToMatch(three, balls[2]), three);
  assert.equal(addToMatch(three, balls[4]), three);
  assert.equal(addToMatch(null, balls[4]), null);
  assert.equal(addToMatch(three, match(10, 500)[0]).length, 1);
  for (const ball of match(16, 500)) assert.equal(beforeMatch(ball), 500);
});

test('overs: the totals add up to the score, and a filter hides balls but not totals', () => {
  for (const seed of SEEDS) {
    const balls = match(seed), overs = oversOf(balls);
    for (const innings of [1, 2]) {
      const mine = overs.filter((o) => o.last.innings === innings), { score } = balls.findLast((b) => b.innings === innings);
      assert.deepEqual([sum(mine, 'runs'), sum(mine, 'wickets')], [score.runs, score.wickets]);
    }
    assert.equal(overs[0].last, balls.at(-1));                 // newest over first
    assert.equal(overs[0].balls[0], balls.at(-1));             // newest ball first
    for (const over of oversOf(balls, 'wickets')) {
      assert.ok(over.balls.every((b) => b.wicket) && over.balls.length === over.wickets);
      assert.equal(over.runs, overs.find((o) => o.key === over.key).runs);
    }
  }
});

test('big moments: every wicket and six once, and a fifty for each batter who has one', () => {
  for (const seed of SEEDS) {
    const balls = match(seed), moments = momentsOf(balls), card = balls.reduce(addToCard, newCard());
    const count = (kind) => moments.filter((m) => m.kind === kind).length;
    const batters = card.innings.flatMap((i) => i.batters);
    assert.equal(count('wicket'), sum(card.innings, 'wickets'));
    assert.equal(count('six'), sum(batters, 'sixes'));
    assert.equal(count('fifty'), batters.reduce((total, b) => total + Math.floor(b.runs / 50), 0));
    assert.ok(momentsOf(balls.slice(60)).every((m) => m.kind !== 'fifty'));
    assert.equal(new Set(moments.map((m) => m.id)).size, moments.length); // React needs different keys
  }
});

test('the race: ends at the final scores, and gives the score at the same stage', () => {
  for (const seed of SEEDS) {
    const balls = match(seed), race = raceOf(balls);
    for (const steps of race) assert.ok(steps.every((s, i) => i === 0 || (s.legal >= steps[i - 1].legal && s.runs >= steps[i - 1].runs)));
    const first = balls.filter((b) => b.innings === 1);
    assert.equal(runsAfter(race[0], 120), first.at(-1).score.runs);
    assert.equal(runsAfter(race[0], 30), first.findLast((b) => 120 - b.score.ballsLeft <= 30).score.runs);
    assert.equal(runsAfter(race[0], 0), first[0].legal ? 0 : first.findLast((b) => b.score.ballsLeft === 120).score.runs);
  }
  assert.deepEqual(raceOf([]), [[], []]);
});

test("a batter's runs in ones, twos, fours and sixes add up to the scorecard", () => {
  for (const seed of SEEDS) {
    const balls = match(seed);
    for (const { number, batters } of balls.reduce(addToCard, newCard()).innings) {
      for (const batter of batters) {
        const { dots, parts } = scoringOf(balls, number, batter.name);
        assert.equal(sum(parts, 'runs'), batter.runs);
        assert.equal(dots + parts.reduce((n, p) => n + p.runs / p.value, 0), batter.balls);
      }
    }
  }
});

test('missed balls: nothing for one or two, otherwise what happened', () => {
  const balls = match(2);
  assert.equal(missedOf(balls.slice(0, 2)), null);
  const missed = balls.slice(20, 60);
  assert.deepEqual(missedOf(missed), {
    balls: 40, runs: missed.reduce((n, b) => n + b.runs.total, 0), wickets: missed.filter((b) => b.wicket).length,
    boundaries: missed.filter((b) => [4, 6].includes(b.runs.bat)).length,
  });
});

test('the sky goes from afternoon to night, and changes only once in an over', () => {
  for (const seed of SEEDS) {
    const balls = match(seed), days = balls.map((b) => dayOf(b.score));
    assert.equal(days[0], 0);
    assert.ok(days.every((d, i) => d >= 0 && d <= 1 && (i === 0 || d >= days[i - 1])));
    assert.ok(new Set(days).size <= 42);
  }
});

test('before the whole match is here: only this match, and no over with wrong runs', () => {
  const before = match(10).map((b) => ({ ...b, loop: 1 })), balls = match(2, before.length).map((b) => ({ ...b, loop: 2 }));
  const all = [...before, ...balls], whole = oversOf(balls);
  for (let end = before.length + 1; end <= all.length; end += 1) {
    const shown = latestOvers(all.slice(Math.max(0, end - 50), end).reverse());
    assert.equal(shown.at(-1), all[end - 1]);
    assert.ok(shown.every((b) => b.loop === 2));
    for (const over of oversOf(shown).slice(1)) assert.equal(over.runs, whole.find((o) => o.key === over.key).runs);
  }
});
