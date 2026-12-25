import http from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAsk } from './ask.js';
import { createAuth, ensureAdmin } from './auth.js';
import { createChat } from './chat.js';
import { createCommentary } from './commentary.js';
import { Hub } from './hub.js';
import { createModerator } from './moderation.js';
import { createPredictions } from './predictions.js';
import { scorecardOf } from './scorecard.js';
import { Simulator } from './simulator.js';
import { createSummaries } from './summary.js';
import { TEAMS } from './teams.js';

const SLOW_MS = 300; // a ball that takes longer than this to save and send is worth a log line
const DIST = fileURLToPath(new URL('../client/dist', import.meta.url));

const FRIENDLY_SEED = 7;
const DEMO_SEEDS = [2, 10, 16, 24, 29]; // five different matches, one per loop. Keep 2 first: see simulator.js

export async function createServer({
  dist = DIST, // tests pass a folder of their own
  store, intervalMs, seeds = DEMO_SEEDS, admin = null, trustProxy = false, scoreDelayMs = 800, remember,
  commentaryPauses = {}, summaryPauses = {}, // tests make them short
  moderate = null, // tests pass one with short waiting times
  llm = null, // without an AI, chat is moderated by the word list only
  step = (name, work) => work(), // index.js passes one that times each step and stops it if it hangs
  jwtSecret = randomBytes(32).toString('hex'), // tests and laptops only; index.js requires a real one in production
}) {
  if (admin) await step('admin account', () => ensureAdmin(store, admin));
  const auth = createAuth({ store, jwtSecret });

  // Each match has its own simulator, so nothing done to one can change the other.
  const matches = new Map();
  const hub = new Hub({ store, hasMatch: (id) => matches.has(id), remember });
  const predictions = createPredictions({ store, matches, hub, requireAuth: auth.requireAuth });
  const chat = createChat({ store, matches, hub, requireAuth: auth.requireAuth, moderate: moderate ?? createModerator({ llm }) });
  const ask = createAsk({ store, llm, hub, matches, findUser: auth.findUser });
  const commentary = createCommentary({ store, llm, hub, matches, seeds: [...seeds, FRIENDLY_SEED], ...commentaryPauses });
  const summaries = createSummaries({ store, llm, seeds: [...seeds, FRIENDLY_SEED], ...summaryPauses });
  const wordsFor = (where) => ({ ...commentary.lineFor(where), ...summaries.forBall(where) }); // only looks in memory
  const publish = (ball) => {
    hub.publish(ball);
    if (!ball.commentary) commentary.sendMissing(); // its line may have arrived while the ball was being saved
    // Scoring waits a moment, so its work falls between two balls and never competes with sending one.
    if (ball.overEnd || ball.inningsEnd) setTimeout(() => predictions.score(ball.matchId), scoreDelayMs);
  };

  // Tells a slow database (saveMs) from a busy server (loopMs, the longest wait of the event loop since the last ball).
  const loopDelay = monitorEventLoopDelay({ resolution: 20 });
  loopDelay.enable();
  const onTiming = (timing) => {
    const loopMs = Math.round(loopDelay.max / 1e6);
    loopDelay.reset();
    if (timing.saveMs + timing.publishMs >= SLOW_MS) console.warn('slow ball', JSON.stringify({ ...timing, loopMs }));
  };
  const simulator = new Simulator({ matchId: 'demo', seeds, store, intervalMs, publish, onTiming, wordsFor });
  const friendly = new Simulator({ matchId: 'friendly', seeds: [FRIENDLY_SEED], store, intervalMs, publish, repeat: false, wordsFor });
  matches.set('demo', { title: 'Pune Panthers v Chennai Comets', simulator });
  matches.set('friendly', { title: 'Friendly: Pune Panthers v Chennai Comets', simulator: friendly });

  const app = express();
  app.set('trust proxy', trustProxy); // decides what req.ip is; see index.js
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/matches', (req, res) => {
    res.json({
      matches: [...matches].map(([id, { title, simulator: { status, last } }]) => ({
        id, title, status, teams: TEAMS, lastSeq: last?.seq ?? 0, score: last?.score ?? null,
      })),
    });
  });

  app.use('/api/auth', auth.router);

  app.get('/api/matches/:id/balls', async (req, res) => {
    if (!matches.has(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    const since = Number(req.query.since ?? 0);
    if (!Number.isSafeInteger(since) || since < 0) {
      return res.status(400).json({ error: 'since must be a whole number, 0 or more' });
    }
    const missed = hub.missedFromMemory(req.params.id, since);
    if (missed) return res.type('json').send(`{"balls":[${missed.map(([, text]) => text).join(',')}]}`); // the text is ready-made
    res.json({ balls: await store.ballsSince(req.params.id, since) });
  });

  app.get('/api/matches/:id/scorecard', async (req, res) => {
    if (!matches.has(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    const balls = hub.ballsInMemory(req.params.id) ?? await store.ballsSince(req.params.id, 0);
    res.json({ scorecard: scorecardOf(balls.filter((b) => b.loop === balls.at(-1).loop)) }); // the newest loop is "this match"
  });

  app.use('/api/matches', predictions.router, chat.router, ask.router);

  app.post('/api/matches/:id/simulate', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const match = matches.get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.simulator.running) return res.status(202).json({ status: 'live', message: 'This match is already live' });
    match.simulator.run(); // after a finished match this starts a new loop, and seq keeps rising
    res.status(202).json({ status: 'live', message: 'Match started' });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // The website is served from here too, so one live link covers the page, the API and /ws.
  if (existsSync(dist)) {
    // A file in /assets/ has a hash of its content in its name, so it never changes and may be kept for a year.
    // An old name must give 404, not the page: a browser that asks for a script must never get HTML and keep it.
    app.use('/assets', express.static(`${dist}/assets`, { immutable: true, maxAge: '1y', index: false }), (req, res) => res.status(404).end());
    const noCache = (res) => res.set('Cache-Control', 'no-cache'); // "ask me first", so a new version is seen at once
    app.use(express.static(dist, { setHeaders: noCache }));
    app.use((req, res) => res.sendFile('index.html', { root: dist, headers: { 'Cache-Control': 'no-cache' } }));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  const server = http.createServer(app);
  // Render's proxy keeps connections open and uses them again. Node closes a quiet one after 5 seconds by default, and if
  // the proxy uses it at that same moment, the fan gets an error (we saw HTTP 520). So let the proxy be the first to close.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000; // must be longer than the line above
  hub.attach(server);
  await step('last ball', () => Promise.all([simulator.load(), friendly.load()]));

  // Everything below starts only once the server is listening. Nobody waits for it, so it can't stop the app from starting.
  server.once('listening', () => {
    simulator.run();
    if (friendly.last && !friendly.last.result) friendly.run(); // it was in the middle of a match, so carry on
    llm?.loadUsage?.().catch((err) => console.error('loading the AI call count failed:', err.message));
    for (const [id, match] of matches) {
      hub.load(id, match.simulator.last?.seq ?? 0)
        .catch((err) => console.error('loading old balls failed, replays come from the database:', err.message));
      predictions.score(id); // what a crash or restart missed. It catches its own errors
    }
    commentary.start(); // catches its own errors too
    summaries.start(); // the same
  });
  return {
    server, simulator, friendly, score: predictions.score,
    async close() {
      simulator.stop();
      friendly.stop();
      commentary.stop();
      summaries.stop();
      loopDelay.disable();
      hub.close();
      await new Promise((done) => { server.close(done); server.closeAllConnections(); });
      await store.close();
    },
  };
}
