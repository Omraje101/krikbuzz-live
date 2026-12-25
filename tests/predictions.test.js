// The timer is set very slow and the tests bowl each ball themselves, so nothing depends on timing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { createServer } from '../server/app.js';
import { overResult, pointsFor, ranked } from '../server/predictions.js';
import { memoryStore } from '../server/store/memory.js';

const jwtSecret = 'test-secret-for-unit-tests-only-0123456789';

async function start(store = memoryStore()) {
  const app = await createServer({ store, intervalMs: 1e8, jwtSecret, scoreDelayMs: 0 });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://localhost:${app.server.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(`${base}/api/matches/${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    return [res.status, await res.json()];
  };
  return {
    ...app, store, base,
    async fan(name) {
      await store.createUser({ id: name, name, email: `${name}@example.com`, role: 'fan', passwordHash: 'x:00' });
      return jwt.sign({}, jwtSecret, { subject: name });
    },
    predict: (token, innings, over, bucket, match = 'demo') => call('POST', `${match}/predictions`, { token, body: { innings, over, bucket } }),
    mine: async (token, match = 'demo') => (await call('GET', `${match}/predictions/me`, { token }))[1],
    board: async (match = 'demo') => (await call('GET', `${match}/leaderboard`))[1].leaderboard,
    call,
    async bowl(n, sim = app.simulator) { for (let i = 0; i < n; i++) await sim.tick(); await sleep(20); }, // the pause lets scoring finish
    async bowlUntil(done, sim = app.simulator) { do await sim.tick(); while (!done(sim.last)); await sleep(20); },
  };
}
const run = (name, fn) => test(name, async () => {
  const app = await start();
  try { await fn(app); } finally { await app.close(); }
});
const runsIn = (balls, innings, over) => balls.filter((b) => b.innings === innings && b.over === over).reduce((n, b) => n + b.runs.total, 0);

test('bucket edges and points', () => {
  const table = { // runs: points for 0-5, 6-10, 11+
    0: [10, 3, 0], 5: [10, 3, 0], 6: [3, 10, 3], 10: [3, 10, 3], 11: [0, 3, 10], 36: [0, 3, 10],
  };
  for (const [runs, points] of Object.entries(table)) {
    assert.deepEqual(['0-5', '6-10', '11+'].map((b) => pointsFor(b, Number(runs))), points, `${runs} runs`);
  }
});

test('over result: extras count, unfinished waits, cut short is scored, never bowled is void', () => {
  const ball = (over, total, more) => ({ over, runs: { total }, ...more });
  const wide = ball(3, 5, { extraType: 'wide' });
  assert.deepEqual(overResult([ball(3, 1), wide], 3), { status: 'waiting' });
  assert.deepEqual(overResult([ball(3, 1), wide, ball(3, 0, { overEnd: true })], 3), { status: 'scored', runs: 6 });
  const allOut = [ball(3, 4), ball(3, 0, { inningsEnd: true })];
  assert.deepEqual(overResult(allOut, 3), { status: 'scored', runs: 4 });
  assert.deepEqual(overResult(allOut, 4), { status: 'void', runs: null });
  assert.deepEqual(overResult([], 4), { status: 'waiting' });
});

test('equal points share a rank', () => {
  assert.deepEqual(ranked([{ points: 9 }, { points: 5 }, { points: 5 }, { points: 1 }]).map((r) => r.rank), [1, 2, 2, 4]);
});

run('answers: 201, 400, 401, 404 and two different 409s', async (app) => {
  const token = await app.fan('asha');
  await app.bowl(1);
  const [status, { prediction }] = await app.predict(token, 1, 2, '6-10');
  assert.equal(status, 201);
  assert.deepEqual(prediction, { loop: 1, innings: 1, over: 2, bucket: '6-10', status: 'waiting', runs: null, points: 0 });
  assert.equal((await app.predict(token, 2, 20, '11+'))[0], 201); // any over that has not started

  for (const [innings, over, bucket] of [[3, 2, '0-5'], ['1', 2, '0-5'], [1, 0, '0-5'], [1, 21, '0-5'], [1, 2.5, '0-5'],
    [1, '3', '0-5'], [1, 3, '11'], [1, 3, { $ne: null }], [1, 3, undefined], [{ $gt: 0 }, 3, '0-5']]) {
    assert.equal((await app.predict(token, innings, over, bucket))[0], 400, JSON.stringify([innings, over, bucket]));
  }
  assert.equal((await app.predict(undefined, 1, 3, '0-5'))[0], 401);
  assert.equal((await app.call('GET', 'demo/predictions/me'))[0], 401);
  assert.equal((await app.predict(token, 1, 3, '0-5', 'nope'))[0], 404);
  assert.equal((await app.call('GET', 'nope/leaderboard'))[0], 404);

  const started = await app.predict(token, 1, 1, '0-5');
  const twice = await app.predict(token, 1, 2, '0-5');
  assert.deepEqual([started[0], twice[0]], [409, 409]);
  assert.notEqual(started[1].error, twice[1].error);
});

run('20 requests at the same moment save one prediction', async (app) => {
  const token = await app.fan('asha');
  const codes = (await Promise.all(Array.from({ length: 20 }, () => app.predict(token, 1, 1, '0-5')))).map((r) => r[0]);
  assert.equal(codes.filter((c) => c === 201).length, 1);
  assert.equal(codes.filter((c) => c === 409).length, 19);
  assert.equal((await app.mine(token)).predictions.length, 1);
});

test('an over locks before its first ball is saved, and a wide locks it too', async () => {
  const store = memoryStore();
  let finishSaving;
  const app = await start({ ...store, insertBall: async (b) => {
    await new Promise((r) => { finishSaving = r; });
    return store.insertBall(b);
  } });
  try {
    const token = await app.fan('asha');
    app.simulator.scripts.set(2, [{ innings: 1, over: 1, ball: 1, runs: { total: 1 }, extraType: 'wide', legal: false }, ...app.simulator.script(2)]);
    assert.equal((await app.predict(token, 1, 1, '0-5'))[0], 201); // before the match

    const other = await app.fan('ravi');
    const saving = app.simulator.tick(); // the wide is on its way to the database
    assert.equal((await store.lastBall('demo')), null);
    assert.equal((await app.predict(other, 1, 1, '0-5'))[0], 409);
    finishSaving();
    await saving;
    assert.equal((await app.predict(other, 1, 1, '0-5'))[0], 409);
    assert.equal((await app.predict(other, 1, 2, '0-5'))[0], 201);
  } finally { await app.close(); }
});

run('points appear after the over, on the leaderboard and over /ws, without changing ball messages', async (app) => {
  const names = { '0-5': 'low', '6-10': 'mid', '11+': 'high' };
  const tokens = {};
  for (const [bucket, name] of Object.entries(names)) {
    tokens[bucket] = await app.fan(name);
    await app.predict(tokens[bucket], 1, 1, bucket);
  }
  const messages = [];
  const ws = new WebSocket(`${app.base.replace('http', 'ws')}/ws?matchId=demo&since=0`);
  ws.on('message', (m) => messages.push(JSON.parse(m)));
  await new Promise((r) => ws.on('open', r));

  await app.bowl(1);
  assert.deepEqual(await app.board(), []); // nothing is scored during the over
  await app.bowlUntil((b) => b.overEnd);

  const balls = await app.store.ballsSince('demo', 0);
  const runs = runsIn(balls, 1, 1);
  const board = await app.board();
  for (const [bucket, name] of Object.entries(names)) {
    const row = board.find((r) => r.name === name);
    assert.deepEqual(Object.keys(row).sort(), ['correct', 'name', 'points', 'predictions', 'rank', 'userId']); // no email
    assert.equal(row.points, pointsFor(bucket, runs));
    assert.equal(row.correct, row.points === 10 ? 1 : 0);
    const mine = await app.mine(tokens[bucket]);
    assert.equal(mine.points, row.points);
    assert.equal(mine.predictions[0].runs, runs);
  }
  assert.equal(board[0].points, 10);

  await sleep(50);
  assert.deepEqual(messages.filter((m) => m.type === 'ball').map((m) => m.seq), balls.map((b) => b.seq));
  assert.deepEqual(messages.find((m) => m.type === 'ball'), balls[0]);
  const boards = messages.filter((m) => m.type === 'leaderboard');
  assert.equal(boards.length, 1);
  assert.equal('seq' in boards[0], false);
  assert.deepEqual(boards[0].leaderboard, board);
  assert.ok(messages.indexOf(boards[0]) > messages.findIndex((m) => m.overEnd)); // after the ball

  await Promise.all([app.score('demo'), app.score('demo')]); // scoring again changes nothing
  assert.deepEqual(await app.board(), board);
});

run('a whole match: every over is scored from its own balls, void after an innings ends mid-over', async (app) => {
  const token = await app.fan('asha');
  const guess = (innings, over) => ['0-5', '6-10', '11+'][(innings + over) % 3];
  for (const innings of [1, 2]) for (let over = 1; over <= 20; over++) assert.equal((await app.predict(token, innings, over, guess(innings, over), 'friendly'))[0], 201);
  await app.bowlUntil((b) => b.result, app.friendly);

  const balls = await app.store.ballsSince('friendly', 0);
  const end = balls.find((b) => b.inningsEnd);
  assert.ok(end.over < 20 && !end.overEnd, 'this seed should end an innings mid-over');
  let points = 0, scored = 0;
  const saved = await app.store.recentPredictions('friendly', 'asha', 100);
  assert.equal(saved.length, 40);
  for (const p of saved) {
    const bowled = balls.some((b) => b.innings === p.innings && b.over === p.over);
    assert.equal(p.status, bowled ? 'scored' : 'void');
    if (bowled) assert.equal(p.runs, runsIn(balls, p.innings, p.over));
    assert.equal(p.points, bowled ? pointsFor(p.bucket, p.runs) : 0);
    points += p.points; scored += bowled ? 1 : 0;
  }
  assert.ok(saved.some((p) => p.status === 'void'));
  const [row] = await app.board('friendly');
  assert.deepEqual([row.points, row.predictions], [points, scored]);
  assert.deepEqual(await app.board('demo'), []); // the matches have separate leaderboards

  // The next loop opens over 1 again, and points add up across loops.
  assert.equal((await app.predict(token, 1, 1, '0-5', 'friendly'))[0], 201);
  await app.bowlUntil((b) => b.overEnd, app.friendly);
  assert.equal((await app.board('friendly'))[0].points, points + pointsFor('0-5', runsIn(balls, 1, 1)));
});

test('restart in the middle of an over keeps the lock and the predictions', async () => {
  const store = memoryStore();
  let app = await start(store);
  const token = await app.fan('asha');
  await app.predict(token, 1, 1, '0-5');
  await app.predict(token, 1, 2, '6-10');
  await app.bowl(3);
  await app.close();
  app = await start(store);
  try {
    assert.equal((await app.predict(token, 1, 1, '0-5'))[1].error, 'This over has already started');
    assert.equal((await app.predict(token, 1, 2, '0-5'))[1].error, 'You already predicted this over');
    await app.bowlUntil((b) => b.overEnd && b.over === 2);
    const { predictions } = await app.mine(token);
    const balls = await store.ballsSince('demo', 0);
    assert.deepEqual(predictions.map((p) => [p.over, p.status, p.runs]), [[2, 'scored', runsIn(balls, 1, 2)], [1, 'scored', runsIn(balls, 1, 1)]]);
  } finally { await app.close(); }
});

test('a scoring error does not stop the match, and startup scores what was missed', async () => {
  const store = memoryStore();
  let app = await start({ ...store, waitingOvers: async () => { throw new Error('test: database is down'); } });
  const token = await app.fan('asha');
  await app.predict(token, 1, 1, '0-5');
  await app.bowlUntil((b) => b.overEnd);
  await app.bowl(2);
  assert.equal(app.simulator.last.over, 2); // still going
  assert.equal((await app.mine(token)).predictions[0].status, 'waiting');
  await app.close();

  app = await start(store);
  try {
    assert.equal((await app.mine(token)).predictions[0].status, 'scored');
  } finally { await app.close(); }
});

test('a prediction whose balls were already deleted becomes void, not waiting for ever', async () => {
  const store = memoryStore();
  await store.createPrediction({ matchId: 'demo', loop: 1, innings: 1, over: 1, userId: 'asha', name: 'asha', bucket: '0-5', status: 'waiting', runs: null, points: 0 });
  await store.insertBall({ matchId: 'demo', seq: 900, loop: 4, index: 0, innings: 1, over: 1, runs: { total: 0 } });
  const app = await start(store);
  try {
    assert.equal((await store.recentPredictions('demo', 'asha', 1))[0].status, 'void');
  } finally { await app.close(); }
});

test('two servers on one store: the one that is a ball behind refuses a late prediction', async () => {
  const store = memoryStore();
  const ahead = await start(store);
  const behind = await start(store);
  try {
    const token = await ahead.fan('asha');
    await ahead.bowlUntil((b) => b.overEnd);
    await behind.simulator.load(); // both have now seen over 1
    await ahead.bowl(1);           // only one server knows that over 2 has started
    assert.equal(behind.simulator.current.over, 1);
    const [status, body] = await behind.predict(token, 1, 2, '0-5');
    assert.equal(status, 409);
    assert.equal(body.error, 'This over has already started');
    assert.equal((await behind.predict(token, 1, 3, '0-5'))[0], 201);
    assert.equal((await ahead.predict(token, 1, 3, '0-5'))[0], 409); // one per over across both servers

    // The other server finished the match: a prediction belongs to the new loop, not the old one.
    await ahead.bowlUntil((b) => b.result);
    const [, { prediction }] = await behind.predict(token, 1, 1, '0-5');
    assert.equal(prediction.loop, 2);
    await ahead.bowl(1);
    assert.equal((await behind.predict(token, 1, 1, '6-10'))[0], 409);
  } finally { await behind.close(); await ahead.close(); }
});
