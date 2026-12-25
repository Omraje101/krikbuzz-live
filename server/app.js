import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAuth, ensureAdmin } from './auth.js';
import { Hub } from './hub.js';
import { Simulator } from './simulator.js';
import { TEAMS } from './teams.js';

const DIST = fileURLToPath(new URL('../client/dist', import.meta.url));

export async function createServer({
  store, intervalMs, seed = 2, admin = null, trustProxy = false,
  jwtSecret = randomBytes(32).toString('hex'), // tests and laptops only; index.js requires a real one in production
}) {
  if (admin) await ensureAdmin(store, admin);
  const auth = createAuth({ store, jwtSecret });

  // Each match has its own simulator, so nothing done to one can change the other.
  const matches = new Map();
  const hub = new Hub({ store, hasMatch: (id) => matches.has(id) });
  const publish = (ball) => hub.publish(ball);
  const simulator = new Simulator({ matchId: 'demo', seed, store, intervalMs, publish });
  const friendly = new Simulator({ matchId: 'friendly', seed: 7, store, intervalMs, publish, repeat: false });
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
    res.json({ balls: await store.ballsSince(req.params.id, since) });
  });

  app.post('/api/matches/:id/simulate', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const match = matches.get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const { status } = match.simulator;
    if (status === 'finished') return res.status(409).json({ error: 'This match has finished' });
    if (status === 'live') return res.status(202).json({ status, message: 'This match is already live' });
    match.simulator.run();
    res.status(202).json({ status: 'live', message: 'Match started' });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // The website is served from here too, so one live link covers the page, the API and /ws.
  if (existsSync(DIST)) {
    app.use(express.static(DIST));
    app.use((req, res) => res.sendFile('index.html', { root: DIST }));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  const server = http.createServer(app);
  hub.attach(server);
  await simulator.start();
  await friendly.load();
  if (friendly.last) friendly.run(); // it was started before this restart, so carry on
  return {
    server, simulator,
    async close() {
      simulator.stop();
      friendly.stop();
      hub.close();
      await new Promise((done) => { server.close(done); server.closeAllConnections(); });
      await store.close();
    },
  };
}
