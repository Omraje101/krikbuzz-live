// The numbers behind the run chart, checked against the engine for every match the app can play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playMatch } from '../server/engine.js';
import { addToOvers, beforeMatch } from '../client/src/overs.js';

const match = (seed, before = 0) => playMatch(seed).balls.map((b, index) => ({ ...b, index, seq: before + index + 1 }));
const sum = (list, field) => list.reduce((total, over) => total + over[field], 0);

test('the overs add up to the score after every ball of every match', () => {
  for (const seed of [2, 7, 10, 16, 24, 29]) {
    let overs = null;
    for (const ball of match(seed)) {
      overs = addToOvers(overs, ball);
      const list = overs.innings[ball.innings - 1];
      assert.deepEqual([sum(list, 'runs'), sum(list, 'wickets'), list.length], [ball.score.runs, ball.score.wickets, ball.over]);
    }
  }
});

test('a repeated or missing ball changes nothing, and a new match starts again', () => {
  const balls = match(2);
  const three = balls.slice(0, 3).reduce(addToOvers, null);
  assert.equal(addToOvers(three, balls[2]), three);
  assert.equal(addToOvers(three, balls[4]), three);
  assert.equal(addToOvers(null, balls[4]), null);
  const next = addToOvers(three, match(10, 500)[0]);
  assert.deepEqual([next.seq, next.innings[0].length, next.innings[1].length], [501, 1, 0]);
});

test('the request for a whole match starts at its first ball', () => {
  for (const ball of match(16, 500)) assert.equal(beforeMatch(ball), 500);
});
