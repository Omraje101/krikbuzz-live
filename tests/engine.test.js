import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, newInnings, playMatch, resultOf } from '../server/engine.js';

test('a wide adds a run but not a legal ball', () => {
  const s = newInnings(1, 'PUN');
  const b = applyDelivery(s, { extra: 1, extraType: 'wide' });
  assert.equal(b.score.runs, 1);
  assert.equal(b.score.overs, '0.0');
  assert.equal(s.batters['Arjun Kale'].balls, 0);
  assert.equal(s.striker, 'Arjun Kale'); // nobody ran
});

test('byes count for the team, not the batter or bowler', () => {
  const s = newInnings(1, 'PUN');
  const b = applyDelivery(s, { extra: 1, extraType: 'bye' });
  assert.equal(b.score.runs, 1);
  assert.equal(s.batters['Arjun Kale'].runs, 0);
  assert.equal(s.bowlers[b.bowler].runs, 0);
  assert.equal(s.striker, 'Dev Bhosle');
});

test('batters swap ends after a single and after an over', () => {
  const s = newInnings(1, 'PUN');
  applyDelivery(s, { bat: 1 });
  assert.equal(s.striker, 'Dev Bhosle');
  for (let i = 0; i < 5; i++) applyDelivery(s, { bat: 0 });
  assert.equal(s.striker, 'Arjun Kale');
});

test('a run-out is a team wicket but not the bowler\'s', () => {
  const s = newInnings(1, 'PUN');
  const b = applyDelivery(s, { wicket: 'run out' });
  assert.equal(s.wickets, 1);
  assert.equal(s.bowlers[b.bowler].wickets, 0);
});

test('ten wickets end the innings', () => {
  const s = newInnings(1, 'PUN');
  for (let i = 0; i < 10; i++) applyDelivery(s, { wicket: 'bowled' });
  assert.equal(s.done, true);
  assert.throws(() => applyDelivery(s, { bat: 1 }));
});

test('200 random matches add up on every ball', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { balls, innings } = playMatch(seed);
    for (const s of innings) {
      const mine = balls.filter((b) => b.innings === s.number);
      let runs = 0, wickets = 0, legal = 0;
      for (const b of mine) { // count again, independently of the engine
        runs += b.runs.total; wickets += b.wicket ? 1 : 0; legal += b.legal ? 1 : 0;
        assert.equal(b.score.runs, runs);
        assert.equal(b.score.wickets, wickets);
        assert.equal(b.score.overs, `${Math.floor(legal / 6)}.${legal % 6}`);
      }
      const batted = Object.values(s.batters).reduce((n, x) => n + x.runs, 0);
      assert.equal(batted + s.extras, s.runs);
      assert.ok(Object.values(s.bowlers).every((x) => x.legalBalls <= 24));
    }
    assert.equal(balls.at(-1).result, resultOf(...innings));
  }
});
