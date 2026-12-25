// Like the judges' test: 50 fans on one link, every ball to everyone within 1 second.
// Usage: npm run load-test -- https://your-app.example.com
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';

const base = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
const FANS = 50, SECONDS = 30, LIMIT_MS = 1000;
const lastSeq = async () => (await (await fetch(`${base}/api/matches`)).json()).matches.find((m) => m.id === 'demo').lastSeq;

const url = `${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${await lastSeq()}`;
const arrivals = new Map(); // seq -> [{ at, ts }], one for each fan that got the ball
let errors = 0, open = 0, finished = false;
const fans = Array.from({ length: FANS }, () => {
  const ws = new WebSocket(url);
  ws.on('open', () => open++);
  ws.on('error', () => errors++);
  ws.on('close', () => { if (!finished) errors++; }); // a fan was dropped
  ws.on('message', (m) => {
    const b = JSON.parse(m);
    if (b.type !== 'ball') return;
    if (!arrivals.has(b.seq)) arrivals.set(b.seq, []);
    arrivals.get(b.seq).push({ at: Date.now(), ts: b.ts });
  });
  return ws;
});

const started = Date.now();
while (open < FANS && Date.now() - started < 20_000) await sleep(50);
const connectMs = Date.now() - started;

// Only balls bowled from now on count. Earlier ones may be replays, which are old on purpose.
const from = await lastSeq();
await sleep(SECONDS * 1000);
const to = Math.max(from, ...arrivals.keys());
await sleep(LIMIT_MS); // give the last ball its full second to reach everyone
finished = true;
fans.forEach((ws) => ws.close());

const seqs = Array.from({ length: to - from }, (_, i) => from + 1 + i); // also notices a ball that nobody got
const missing = seqs.filter((s) => arrivals.get(s)?.length !== FANS);
const delays = seqs.flatMap((s) => arrivals.get(s) ?? []).map((x) => x.at - x.ts).sort((a, b) => a - b);
const worst = delays.at(-1);
const ok = open === FANS && seqs.length > 0 && !missing.length && !errors && worst < LIMIT_MS;
// Delays compare your clock with the server's, so a wrong laptop clock skews them.
console.log({
  fans: open, connectMs, balls: seqs.length, missing, errors,
  slowBalls: seqs.filter((s) => arrivals.get(s)?.some((x) => x.at - x.ts >= LIMIT_MS)),
  medianDelayMs: delays[Math.floor(delays.length / 2)], worstDelayMs: worst, result: ok ? 'PASS' : 'FAIL',
});
process.exit(ok ? 0 : 1);
