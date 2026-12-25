import http from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Hub } from './hub.js';
import { Simulator } from './simulator.js';
import { TEAMS } from './teams.js';

const DIST = fileURLToPath(new URL('../client/dist', import.meta.url));

export async function createServer({ store, intervalMs, seed = 2 }) {
  const matches = new Map([['demo', { id: 'demo', title: 'Pune Panthers v Chennai Comets', status: 'live' }]]);
  const hub = new Hub({ store, hasMatch: (id) => matches.has(id) });
  const simulator = new Simulator({ matchId: 'demo', seed, store, intervalMs, publish: (b) => hub.publish(b) });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/matches', (req, res) => {
    const last = simulator.last;
    res.json({
      matches: [...matches.values()].map((m) => ({
        ...m, teams: TEAMS, lastSeq: last?.seq ?? 0, score: last?.score ?? null,
      })),
    });
  });

  app.get('/api/matches/:id/balls', async (req, res) => {
    if (!matches.has(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    const since = Number(req.query.since ?? 0);
    if (!Number.isSafeInteger(since) || since < 0) {
      return res.status(400).json({ error: 'since must be a whole number, 0 or more' });
    }
    res.json({ balls: await store.ballsSince(req.params.id, since) });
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
  return {
    server, simulator,
    async close() {
      simulator.stop();
      hub.close();
      await new Promise((done) => { server.close(done); server.closeAllConnections(); });
      await store.close();
    },
  };
}
