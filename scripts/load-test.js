// Copy of the judges' test: 50 fans on one link, every ball to everyone within 1 second.
// Usage: npm run load-test -- https://your-app.example.com
import { WebSocket } from 'ws';
const base = process.argv[2] ?? 'http://localhost:4000';
const FANS = 50, SECONDS = 30;
const { matches } = await (await fetch(`${base}/api/matches`)).json();
const url = `${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${matches[0].lastSeq}`;
const arrivals = new Map(); // seq -> arrival times
let errors = 0;
const fans = Array.from({ length: FANS }, () => {
  const ws = new WebSocket(url);
  ws.on('error', () => errors++);
  ws.on('message', (m) => {
    const b = JSON.parse(m);
    if (b.type !== 'ball') return;
    if (!arrivals.has(b.seq)) arrivals.set(b.seq, []);
    arrivals.get(b.seq).push({ at: Date.now(), ts: b.ts });
  });
  return ws;
});
await new Promise((r) => setTimeout(r, SECONDS * 1000));
fans.forEach((ws) => ws.close());
const seqs = [...arrivals.keys()].sort((a, b) => a - b);
const missing = seqs.filter((s) => arrivals.get(s).length !== FANS);
const worst = Math.max(...[...arrivals.values()].flat().map((x) => x.at - x.ts));
const ok = seqs.length > 0 && !missing.length && !errors && worst < 1000;
// worst compares your clock with the server's, so a wrong laptop clock skews it
console.log({ balls: seqs.length, missing, errors, worstDelayMs: worst, result: ok ? 'PASS' : 'FAIL' });
process.exit(ok ? 0 : 1);
