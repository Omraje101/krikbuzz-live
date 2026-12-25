import { createServer } from './app.js';
import { memoryStore } from './store/memory.js';
import { mongoStore } from './store/mongo.js';

const { MONGODB_URI, MONGODB_DB, PORT = 4000, NODE_ENV, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, RENDER } = process.env;
for (const name of ['MONGODB_URI', 'JWT_SECRET']) {
  if (NODE_ENV === 'production' && !process.env[name]) {
    console.error(`${name} is required in production`);
    process.exit(1);
  }
}
// No default name: guessing "krikbuzz" would let a laptop write to the live match.
if (MONGODB_URI && !MONGODB_DB) {
  console.error('MONGODB_DB is required with MONGODB_URI (krikbuzz_dev on a laptop, krikbuzz on Render)');
  process.exit(1);
}
if (!MONGODB_URI) console.warn('No MONGODB_URI: using memory, data is lost on restart');
if (!JWT_SECRET) console.warn('No JWT_SECRET: using a random one, everyone is logged out on restart');
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) console.warn('No ADMIN_EMAIL and ADMIN_PASSWORD: no admin is created');

const app = await createServer({
  store: MONGODB_URI ? await mongoStore(MONGODB_URI, MONGODB_DB) : memoryStore(),
  intervalMs: 2500, // the brief needs at least one ball every 3 s; this leaves some slack
  jwtSecret: JWT_SECRET || undefined,
  admin: ADMIN_EMAIL && ADMIN_PASSWORD ? { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } : null,
  // Render sets RENDER. Its proxy adds the caller's address at the END of X-Forwarded-For, so trust one
  // step only: anything before that could be typed in by the caller. On a laptop there is no proxy.
  trustProxy: RENDER ? 1 : false,
});
app.server.listen(PORT, () => console.log(`Krikbuzz Live on http://localhost:${PORT}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
