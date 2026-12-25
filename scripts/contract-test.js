// Checks every endpoint and field of the brief's "Required contract" against a running server, like the judges' tests do.
// Usage: npm run contract-test -- https://your-app.example.com
// It signs up one fan with an address nobody can own, makes one prediction and sends a few chat messages.
// The API has no way to delete those. Add "--clean <database>" to remove them from MongoDB afterwards (needs MONGODB_URI).
// It only ever deletes what belongs to the fan it has just made.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';

const isText = (x) => typeof x === 'string' && x.length > 0;

/** Returns { passed, failed, userId }. log gets one line for each check. */
export async function runContract(base, log = console.log) {
  let passed = 0, failed = 0;
  const sockets = [];
  function check(name, ok, got) {
    if (ok) passed++; else failed++;
    log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got: ${JSON.stringify(got)?.slice(0, 300)}`}`);
  }
  async function call(method, path, body, token) {
    const res = await fetch(`${base}/api${path}`, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  /** A fan on the WebSocket. Everything it receives is kept in "got". */
  async function connect(since) {
    const got = [];
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
    sockets.push(ws);
    ws.on('message', (text) => got.push({ ...JSON.parse(text), at: Date.now() }));
    await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
    return { got, balls: () => got.filter((m) => m.type === 'ball') };
  }
  async function until(test, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (test()) return true;
    return false;
  }
  let userId = null;

  try {
    // ---------- health and auth ----------
    let r = await call('GET', '/health');
    check('GET /api/health gives { "status": "ok" }', r.status === 200 && JSON.stringify(r.data) === '{"status":"ok"}', r);

    const fan = { email: `contract-test-${randomUUID()}@example.com`, password: randomUUID(), name: 'Contract test' };
    r = await call('POST', '/auth/signup', { ...fan, role: 'admin' });
    userId = r.data?.user?.id ?? null;
    check('POST /api/auth/signup {email,password,name} gives { token, user }', r.status === 201 && isText(r.data?.token) && r.data.user?.email === fan.email && r.data.user.name === fan.name, r.status);
    check('a new user is a fan, even when the request asks for admin', r.data?.user?.role === 'fan', r.data?.user?.role);
    check('the password and its hash are never sent back', !/password/i.test(JSON.stringify(r.data)), Object.keys(r.data?.user ?? {}));
    r = await call('POST', '/auth/signup', fan);
    check('the same email twice is refused (409)', r.status === 409, r);
    r = await call('POST', '/auth/login', { email: fan.email, password: fan.password });
    check('POST /api/auth/login {email,password} gives { token, user }', r.status === 200 && isText(r.data?.token) && r.data.user?.id === userId, r.status);
    const token = r.data?.token;
    r = await call('POST', '/auth/login', { email: fan.email, password: 'wrong' });
    check('a wrong password is refused (401)', r.status === 401, r);

    // ---------- matches and balls ----------
    r = await call('GET', '/matches');
    const demo = r.data?.matches?.find((m) => m.id === 'demo');
    check('GET /api/matches lists the match with id "demo", and it is live', r.status === 200 && demo?.status === 'live', r);
    const since = Math.max(0, demo.lastSeq - 25);
    r = await call('GET', `/matches/demo/balls?since=${since}`);
    const missed = r.data?.balls ?? [];
    check('GET /api/matches/:id/balls?since= gives { "balls": [...] }', r.status === 200 && Array.isArray(r.data?.balls), r);
    check('  every ball after since, in order, without a gap', missed.length >= demo.lastSeq - since && missed.every((b, i) => b.seq === since + 1 + i), missed.map((b) => b.seq));
    r = await call('GET', '/matches/no-such-match/balls?since=0');
    check('an unknown match gives 404', r.status === 404, r);

    // ---------- WebSocket ----------
    const one = await connect(since), two = await connect(since);
    await until(() => one.balls().length > demo.lastSeq - since + 3 && two.balls().length > demo.lastSeq - since + 3, 20_000);
    const balls = one.balls();
    check('WebSocket /ws?matchId=&since=: every ball has "type": "ball" and an integer "seq"', balls.length > 0 && balls.every((b) => Number.isInteger(b.seq)), balls[0]);
    check('  a fan who reconnects gets every missed ball in order, then the live ones', balls.every((b, i) => b.seq === since + 1 + i), balls.map((b) => b.seq));
    check('  every fan gets the same balls', two.balls().slice(0, balls.length - 1).every((b, i) => b.seq === balls[i].seq), two.balls().map((b) => b.seq));
    const live = balls.filter((b) => b.seq > demo.lastSeq + 1);
    check('  live balls arrive within 1 second', live.length > 0 && live.every((b) => b.at - b.ts < 1000), live.map((b) => b.at - b.ts));
    check('  at least one ball every 3 seconds', live.length > 1 && live.every((b, i) => i === 0 || b.ts - live[i - 1].ts <= 3000), live.map((b) => b.ts));
    const { score } = balls.at(-1);
    check('  the score has runs, wickets, overs and run rate', [score?.runs, score?.wickets, score?.runRate].every(Number.isFinite) && /^\d+\.[0-5]$/.test(score.overs), score);

    // ---------- predictions and leaderboard ----------
    const guess = '6-10';
    r = await call('POST', '/matches/demo/predictions', { innings: 1, over: 1, bucket: guess });
    check('a prediction without a login is refused (401)', r.status === 401, r);
    r = await call('POST', '/matches/demo/predictions', { innings: 1, over: 1, bucket: '7' }, token);
    check('a bucket that is not 0-5, 6-10 or 11+ is refused (400)', r.status === 400, r);
    const now = one.balls().at(-1);
    if (!now.result) {
      r = await call('POST', '/matches/demo/predictions', { innings: now.innings, over: now.over, bucket: guess }, token);
      check('an over that has started is locked (409)', r.status === 409, r);
    }
    // The next over, or the first one of the next innings or match
    const next = now.result || (now.innings === 2 && now.over === 20) ? { innings: 1, over: 1 }
      : now.innings === 1 && (now.inningsEnd || now.over === 20) ? { innings: 2, over: 1 } : { innings: now.innings, over: now.over + 1 };
    if (now.innings === 2 && now.over === 20 && !now.result) await until(() => one.balls().at(-1).result, 40_000); // predictions open again after the match
    r = await call('POST', '/matches/demo/predictions', { ...next, bucket: guess }, token);
    if (r.status === 409) { next.over++; r = await call('POST', '/matches/demo/predictions', { ...next, bucket: guess }, token); } // it started just now
    const mine = r.data?.prediction;
    check('POST /api/matches/:id/predictions {innings, over, bucket} is accepted (201)', r.status === 201 && mine?.bucket === guess && mine.over === next.over, r);
    r = await call('POST', '/matches/demo/predictions', { ...next, bucket: '0-5' }, token);
    check('a second prediction for the same over is refused (409)', r.status === 409, r);

    // ---------- chat ----------
    r = await call('POST', '/matches/demo/chat', { text: 'nice shot' });
    check('chat without a login is refused (401)', r.status === 401, r);
    r = await call('POST', '/matches/demo/chat', { text: 'nice shot' }, token);
    const id = r.data?.message?.id;
    check('POST /api/matches/:id/chat {text} is accepted (201)', r.status === 201 && isText(id), r);
    check('  and reaches another fan over the WebSocket', await until(() => two.got.some((m) => m.type === 'chat' && m.id === id), 3000));
    r = await call('POST', '/matches/demo/chat', { text: 'you are a bastard' }, token);
    check('abuse is blocked (422)', r.status === 422, r);
    const statuses = [];
    for (const text of ['well played', 'good game', 'great catch', 'what a six']) statuses.push((await call('POST', '/matches/demo/chat', { text }, token)).status);
    check('5 messages per 10 seconds, the sixth is refused (429)', statuses.join() === '201,201,201,429', statuses);

    // ---------- ask ----------
    r = await call('POST', '/matches/demo/ask', { question: 'Who is the top scorer?' });
    check('POST /api/matches/:id/ask {question} gives { "answer": "..." }', r.status === 200 && isText(r.data?.answer) && Object.keys(r.data).join() === 'answer', r);
    const { data: { scorecard } } = await call('GET', '/matches/demo/scorecard'); // our own extra endpoint, counted from the same balls
    const most = Math.max(0, ...scorecard.innings.flatMap((i) => i.batters).map((b) => b.runs));
    const said = Number(r.data?.answer.match(/(\d+) runs?/)?.[1] ?? 0);
    check('  the number is the one in the data', most - said >= 0 && most - said <= 6, { said, most }); // a ball may fall between the two calls
    r = await call('POST', '/matches/demo/ask', { question: 'Will it rain tomorrow?' });
    check('  a question the data can\'t answer is refused', /can't answer/.test(r.data?.answer) && !/\d/.test(r.data.answer), r);

    // ---------- simulate ----------
    r = await call('POST', '/matches/friendly/simulate', {});
    check('POST /api/matches/:id/simulate without a login is refused (401)', r.status === 401, r);
    r = await call('POST', '/matches/friendly/simulate', {}, token);
    check('  and for a fan (403)', r.status === 403, r);

    // ---------- scoring, last because the over has to be finished ----------
    const { loop } = mine ?? {};
    const inOver = (b) => b.loop === loop && b.innings === next.innings && b.over === next.over;
    const ended = await until(() => one.balls().some((b) => b.loop === loop && b.innings === next.innings && ((inOver(b) && b.overEnd) || b.inningsEnd)), 60_000);
    await until(() => false, 2000); // points are given a moment after the last ball
    const over = one.balls().filter(inOver), runs = over.reduce((n, b) => n + b.runs.total, 0);
    const expected = runs >= 6 && runs <= 10 ? 10 : 3; // for "6-10" both other buckets are the next one
    r = await call('GET', '/matches/demo/leaderboard');
    const row = r.data?.leaderboard?.find((x) => x.userId === userId);
    check('GET /api/matches/:id/leaderboard gives { leaderboard: [...] }', r.status === 200 && Array.isArray(r.data?.leaderboard), r);
    if (over.length === 0) log('SKIP  points: the innings ended before that over was bowled');
    else check(`  the over had ${runs} runs, so "6-10" got ${expected} points`, ended && row?.points === expected, { ended, row });
    log('SKIP  simulate as an admin: this script has no admin password. tests/auth.test.js covers it');
  } catch (err) {
    check('the test ran to the end', false, err.message);
  } finally {
    sockets.forEach((ws) => ws.terminate());
  }
  return { passed, failed, userId };
}

/** Deletes the fan of this run with everything that carries its id. Nothing else can match. */
async function clean(database, userId) {
  const { MongoClient } = await import('mongodb');
  const client = await new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }).connect();
  const db = client.db(database);
  const removed = {
    messages: (await db.collection('messages').deleteMany({ userId })).deletedCount,
    predictions: (await db.collection('predictions').deleteMany({ userId })).deletedCount,
    users: (await db.collection('users').deleteOne({ id: userId, role: 'fan', email: /^contract-test-/ })).deletedCount,
  };
  await client.close();
  console.log('removed what this test made:', JSON.stringify(removed));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [link = 'http://localhost:4000', flag, database] = process.argv.slice(2);
  const { passed, failed, userId } = await runContract(link.replace(/\/$/, ''));
  if (flag === '--clean' && database && userId) await clean(database, userId);
  else if (userId) console.log(`left behind: the fan "Contract test" (${userId}), one prediction and four chat messages`);
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
