// The browser code that has no React in it, tested in Node. The connection runs against the real server.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { EXAMPLES } from '../server/ask.js';
import { createServer } from '../server/app.js';
import { Simulator } from '../server/simulator.js';
import { playMatch } from '../server/engine.js';
import { isOpen } from '../server/predictions.js';
import { memoryStore } from '../server/store/memory.js';
import { scorecardOf } from '../server/scorecard.js';
import { TEAMS } from '../server/teams.js';
import { listen as listenToSpeech, NOT_HEARD, SpeechRecognition, USE_BROWSER } from '../client/src/speech.js';
import { connectToMatch, retryDelay } from '../client/src/connection.js';
import { addBall, addCommentary, announcement, ballFromCard, breakText, describe, mergeMessages, nextOver, resultText, situation, thisOver } from '../client/src/match.js';
import { missedOf } from '../client/src/story.js';
import { ballsToCome, isBeforeMatch, lateText, lockText, newResult, questionText } from '../client/src/picks.js';

const script = playMatch(2).balls.map((b, i) => ({ ...b, seq: i + 1, loop: 1 }));

async function listen(store, port = 0) {
  const app = await createServer({ store, intervalMs: 40 });
  await new Promise((r) => app.server.listen(port, r));
  return { ...app, port: app.server.address().port };
}
function connect(port) {
  const log = { seqs: [], statuses: [], resets: 0, replayed: [] };
  const connection = connectToMatch({
    base: `http://localhost:${port}`, matchId: 'demo',
    onMatch() {}, onBall: (b, { replayed }) => { log.seqs.push(b.seq); if (replayed) log.replayed.push(b); },
    onStatus: (s) => { log.statuses.push(s); if (s === 'reconnecting') log.droppedAt ??= log.seqs.at(-1); }, onReset: () => { log.resets++; log.seqs = []; },
  });
  return { ...connection, log };
}
async function bowl(store, n) {
  const sim = new Simulator({ matchId: 'demo', seeds: [2], store, publish() {} });
  sim.last = await store.lastBall('demo');
  for (let i = 0; i < n; i++) await sim.tick();
}
const assertNoGaps = (seqs) => seqs.forEach((s, i) => i && assert.equal(s, seqs[i - 1] + 1));

test('retry delay grows, has jitter and stops at 15 seconds', () => {
  assert.equal(retryDelay(0, () => 0), 500);
  assert.equal(retryDelay(0, () => 1), 1000);
  assert.equal(retryDelay(2, () => 1), 4000);
  assert.equal(retryDelay(50, () => 1), 15_000);
});

test('first load shows the last 30 balls, then live ones', async () => {
  const store = memoryStore();
  await bowl(store, 100);
  const app = await listen(store);
  const fan = connect(app.port);
  try {
    await sleep(500);
    assert.ok(fan.log.seqs[0] >= 71 && fan.log.seqs[0] < 85, `started at ${fan.log.seqs[0]}`);
    assert.ok(fan.log.seqs.length > 32);
    assertNoGaps(fan.log.seqs);
  } finally { fan.stop(); await app.close(); }
});

test('after a server restart the client reconnects and misses nothing', async () => {
  const store = memoryStore();
  const app = await listen(store);
  const fan = connect(app.port);
  let app2;
  try {
    await sleep(400);
    await app.close();
    const before = fan.log.seqs.at(-1);
    await bowl(store, 40); // more than the 30 a new fan gets, so this proves it sent its own last seq
    app2 = await listen(store, app.port);
    await sleep(2500);
    assert.deepEqual(fan.log.statuses.slice(0, 2), ['live', 'reconnecting']);
    assert.equal(fan.log.statuses.at(-1), 'live');
    assert.ok(fan.log.seqs.at(-1) > before + 40);
    assertNoGaps(fan.log.seqs);
    assert.equal(fan.log.resets, 0);
    // "You missed N balls" counts the balls bowled while we were away, not the live ones after it.
    const replayed = fan.log.replayed.filter((b) => b.seq > fan.log.droppedAt);
    assert.equal(replayed[0].seq, fan.log.droppedAt + 1);
    assertNoGaps(replayed.map((b) => b.seq));
    assert.equal(missedOf(replayed).balls, replayed.length);
    assert.ok(replayed.length >= 40 && replayed.at(-1).seq < fan.log.seqs.at(-1));
  } finally { fan.stop(); await app2?.close(); }
});

test('if the server lost its data, the client starts again', async () => {
  const store = memoryStore();
  await bowl(store, 200);
  const app = await listen(store);
  const fan = connect(app.port);
  let app2;
  try {
    await sleep(300);
    await app.close();
    app2 = await listen(memoryStore(), app.port);
    await sleep(2500);
    assert.equal(fan.log.resets, 1);
    assert.equal(fan.log.seqs[0], 1);
  } finally { fan.stop(); await app2?.close(); }
});

test('duplicate balls and other message types are ignored', async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ matches: [{ id: 'demo', lastSeq: 0 }] }));
  });
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws) => {
    for (const seq of [1, 2, 2, 1, 3]) ws.send(JSON.stringify({ type: 'ball', seq }));
    ws.send(JSON.stringify({ type: 'something-else', seq: 4 }));
  });
  await new Promise((r) => server.listen(0, r));
  const fan = connect(server.address().port);
  try {
    await sleep(300);
    assert.deepEqual(fan.log.seqs, [1, 2, 3]);
  } finally {
    fan.stop();
    for (const ws of wss.clients) ws.terminate();
    server.close();
    server.closeAllConnections();
  }
});

test('balls are described in words, not only by colour', () => {
  const ball = (runs, extraType = null, wicket = null) => describe({ runs: { bat: 0, extra: 0, total: 0, ...runs }, extraType, wicket });
  assert.deepEqual(ball({ bat: 4, total: 4 }), { mark: '4', kind: 'four', text: 'FOUR' });
  assert.deepEqual(ball({ bat: 6, total: 6 }), { mark: '6', kind: 'six', text: 'SIX' });
  assert.equal(ball({}).text, 'No run');
  assert.equal(ball({ bat: 1, total: 1 }).text, '1 run');
  assert.equal(ball({ extra: 5, total: 5 }, 'wide').text, '5 wides');
  assert.equal(ball({ bat: 4, extra: 1, total: 5 }, 'noball').text, 'FOUR off a no-ball');
  assert.equal(ball({}, null, { player: 'Dev Bhosle', how: 'lbw' }).text, 'WICKET! Dev Bhosle, lbw');
});

test('over, chase and announcements are right on every ball of the match', () => {
  let balls = [];
  for (const b of script) {
    balls = addBall(balls, b);
    const over = thisOver(balls);
    assert.equal(over.filter((x) => x.legal).length, b.legal ? b.ball : b.ball - 1);
    assert.equal(Boolean(announcement(b)), Boolean(b.wicket || b.overEnd || b.inningsEnd));
    const next = nextOver(b);
    const later = script.slice(b.seq); // the offered over must not have begun yet
    if (next?.loop === 1) assert.ok(!script.slice(0, b.seq).some((x) => x.innings === next.innings && x.over === next.over));
    if (next?.loop === 1 && b.overEnd) assert.deepEqual([later[0].innings, later[0].over], [next.innings, next.over]);
    if (next === null) assert.ok(b.innings === 2 && b.over === 20);
    if (b.overEnd) assert.equal(lockText(b, over), b.result ? 'Until the first ball' : 'Last chance');
    if (b.score.target !== null && !b.result) {
      const [need, left] = situation(b, TEAMS).match(/\d+/g).map(Number);
      assert.equal(need, b.score.target - b.score.runs);
      assert.equal(left, b.score.ballsLeft);
    }
  }
  assert.equal(balls.length, 150);
  assert.equal(situation(script.at(-1), TEAMS), script.at(-1).result);
  assert.match(breakText(script.at(-1)), /^Match over\./);
});

test('the prediction bar follows the rule of the server on every ball', () => {
  let balls = [];
  for (const b of script) {
    balls = addBall(balls, b);
    const over = thisOver(balls), next = nextOver(b), text = lockText(b, over);
    if (next) assert.ok(isOpen(b, next.innings, next.over) || next.loop > b.loop); // the server still takes a pick for it
    assert.equal(text === 'Last chance', !b.result && (b.overEnd || b.inningsEnd)); // open until the first ball of the over, not closed at the sixth
    if (!b.overEnd && !b.inningsEnd) assert.equal(text.split(' ')[0], String(ballsToCome(b, over)));
    if (next?.innings === 2 && b.innings === 1) assert.match(questionText(b, next), /^Chase/);
  }
  assert.equal(questionText(undefined, nextOver(undefined)), 'First over: how many runs?');
  assert.equal(ballsToCome(undefined, []), 0);
});

test('before a match has started the prediction is open until the first ball, and nothing counts down', () => {
  for (const ball of [undefined, script.at(-1)]) { // a new match, and one that has just ended
    assert.equal(lockText(ball, []), 'Until the first ball');
    assert.equal(isBeforeMatch(ball), true); // the bar then hides its six marks
  }
  for (const ball of script.slice(0, -1)) {
    assert.equal(isBeforeMatch(ball), false);
    assert.notEqual(lockText(ball, [ball]), 'Until the first ball');
  }
});

test('a pick that waited for the login is sent only if its over is still open', () => {
  for (const b of script) { // a fan picks after this ball and is logged in after any later one
    const choice = nextOver(b);
    if (!choice) continue;
    const sendable = script.filter((later) => later.seq >= b.seq && !lateText({ over: choice }, nextOver(later)));
    // The server uses the same rule, so what we send it accepts, and what we drop it would have refused.
    const accepted = script.filter((later) => later.seq >= b.seq && (later.result ? choice.loop > later.loop : choice.loop === later.loop && isOpen(later, choice.innings, choice.over)));
    if (b.overEnd || b.inningsEnd) assert.deepEqual(sendable.map((x) => x.seq), [b.seq]); // the last chance: one ball later it is gone
    for (const ball of sendable) assert.ok(accepted.includes(ball));
  }
  assert.equal(lateText({ over: { loop: 1, innings: 1, over: 5 } }, { loop: 1, innings: 1, over: 6 }), 'Over 5 has already started, so your pick was not sent.');
  assert.ok(lateText({ over: { loop: 1, innings: 1, over: 5 } }, { loop: 2, innings: 1, over: 5 })); // the same over of the next match is another over
  assert.ok(lateText({ over: { loop: 1, innings: 2, over: 20 } }, null)); // the last over of the match
});

test('a result is shown once: only for a prediction that was waiting before', () => {
  const p = (over, status, points = 0) => ({ loop: 1, innings: 1, over, status, points, runs: 8 });
  assert.equal(newResult([p(5, 'waiting')], [p(6, 'waiting'), p(5, 'scored', 10)]).points, 10);
  assert.equal(newResult([p(5, 'scored', 10)], [p(5, 'scored', 10)]), undefined);
  assert.equal(newResult([], [p(5, 'scored', 10)]), undefined); // the first load is not news
  assert.equal(newResult([p(5, 'waiting')], [p(5, 'void')]), undefined);
});

test('what the prediction bar and the points list say', () => {
  assert.deepEqual(nextOver(undefined), { loop: 1, innings: 1, over: 1 });
  assert.deepEqual(nextOver({ ...script.at(-1), loop: 3 }), { loop: 4, innings: 1, over: 1 });
  assert.equal(lockText({}, [{ legal: true }, { legal: false }]), '5 balls left');
  assert.equal(lockText({}, Array(5).fill({ legal: true })), '1 ball left');
  assert.equal(resultText({ status: 'scored', runs: 1, points: 10 }), '1 run, 10 points');
  assert.equal(resultText({ status: 'void' }), 'Not bowled');
});

test('chat messages are merged without duplicates, oldest first', () => {
  const m = (id) => ({ id: `m${id}`, createdAt: new Date(id * 1000).toISOString() });
  const ids = (list) => list.map((x) => x.id);
  const live = mergeMessages(null, [m(3)]); // a live one arrives before the history
  assert.deepEqual(ids(mergeMessages(live, [m(1), m(2), m(3)])), ['m1', 'm2', 'm3']);
  const many = mergeMessages([], Array.from({ length: 205 }, (_, i) => m(i + 1)));
  assert.deepEqual([many.length, many[0].id, many.at(-1).id], [200, 'm6', 'm205']);
});

test('late commentary goes to its own ball, and the page has the same example questions as the server', async () => {
  const balls = addCommentary([{ seq: 2 }, { seq: 1 }], { type: 'commentary', matchId: 'demo', seq: 1, commentary: 'A single.', commentaryBy: 'ai' });
  assert.deepEqual(balls, [{ seq: 2 }, { seq: 1, commentary: 'A single.', commentaryBy: 'ai' }]);
  const page = await readFile(new URL('../client/src/Ask.jsx', import.meta.url), 'utf8');
  for (const question of EXAMPLES) assert.ok(page.includes(question));
});

test('a scoreboard drawn from the saved scorecard says the same as one drawn from the last ball', () => {
  assert.equal(ballFromCard(null), null);
  assert.equal(ballFromCard(scorecardOf([])), null);
  for (let i = 1; i <= script.length; i++) {
    const last = script[i - 1], ball = ballFromCard(scorecardOf(script.slice(0, i)));
    const { batters, ...score } = last.score;
    assert.deepEqual(ball.score, score);
    assert.equal(ball.inningsEnd, last.inningsEnd);
    assert.equal(situation(ball, TEAMS), situation(last, TEAMS));
  }
});

// ---------- voice, with a fake recogniser ----------
let mic;
class FakeRecognition {
  constructor() { mic = this; this.calls = []; }
  start() { this.calls.push('start'); }
  stop() { this.calls.push('stop'); this.onend(); }
  abort() { this.calls.push('abort'); this.onerror({ error: 'aborted' }); this.onend(); }
}
function speak(options) {
  const ends = [];
  return { ends, ...listenToSpeech({ Recognition: FakeRecognition, lang: 'en-IN', onEnd: (result) => ends.push(result), ...options }) };
}
const say = (transcript) => mic.onresult({ results: [[{ transcript }]] });

test('voice: words that were heard go to the page, in a browser and in the installed app', () => {
  assert.equal(SpeechRecognition, null); // Node has none, like some browsers: then there is no button
  for (const installed of [false, true]) {
    const { ends } = speak({ installed });
    assert.equal(mic.lang, 'en-IN');
    say(' who is the top scorer ');
    mic.onend();
    mic.onend(); // a second "end" changes nothing
    assert.deepEqual(ends, [{ text: 'who is the top scorer' }]);
  }
});

test('voice in a browser: it never ends silently', () => {
  for (const [error, message] of [[null, NOT_HEARD], ['no-speech', NOT_HEARD], ['not-allowed', /blocked/], ['network', /internet/], ['something-new', /did not work/]]) {
    const { ends } = speak();
    if (error) mic.onerror({ error });
    mic.onend();
    assert.equal(ends.length, 1);
    if (message === NOT_HEARD) assert.equal(ends[0].problem, NOT_HEARD); else assert.match(ends[0].problem, message);
    assert.equal(ends[0].never, false);
  }
  const empty = speak();
  say('  ');
  mic.onend();
  assert.equal(empty.ends[0].problem, NOT_HEARD);
  const stopped = speak(); // the fan taps the button again before saying anything
  stopped.stop();
  assert.equal(stopped.ends[0].problem, NOT_HEARD);
});

test('voice in the installed app: every failure points to the browser, and the button goes away only if it can never work', () => {
  for (const [error, never] of [[null, false], ['no-speech', false], ['not-allowed', false], ['network', false], ['service-not-allowed', true]]) {
    const { ends } = speak({ installed: true });
    if (error) mic.onerror({ error });
    mic.onend();
    assert.deepEqual(ends, [{ problem: USE_BROWSER, never }]);
  }
});

test('voice: a phone that never answers, or refuses to start, is reported too; leaving the page is quiet', async () => {
  const silent = speak({ installed: true, maxMs: 20 });
  mic.abort = () => {}; // not even an "end" after stopping it
  const left = speak({ maxMs: 20 });
  left.cancel();
  await sleep(60);
  assert.deepEqual(silent.ends, [{ problem: USE_BROWSER, never: false }]);
  assert.deepEqual(left.ends, []);
  class Broken extends FakeRecognition { start() { throw new Error('no'); } }
  assert.match(speak({ Recognition: Broken }).ends[0].problem, /did not work/);
});
