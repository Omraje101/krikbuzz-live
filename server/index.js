import { createServer } from './app.js';
import { memoryStore } from './store/memory.js';
import { mongoStore } from './store/mongo.js';

const { MONGODB_URI, MONGODB_DB, PORT = 4000, NODE_ENV } = process.env;
if (!MONGODB_URI && NODE_ENV === 'production') {
  console.error('MONGODB_URI is required in production');
  process.exit(1);
}
// No default name: guessing "krikbuzz" would let a laptop write to the live match.
if (MONGODB_URI && !MONGODB_DB) {
  console.error('MONGODB_DB is required with MONGODB_URI (krikbuzz_dev on a laptop, krikbuzz on Render)');
  process.exit(1);
}
if (!MONGODB_URI) console.warn('No MONGODB_URI: using memory, data is lost on restart');

const app = await createServer({
  store: MONGODB_URI ? await mongoStore(MONGODB_URI, MONGODB_DB) : memoryStore(),
  intervalMs: 2500, // the brief needs at least one ball every 3 s; this leaves some slack
});
app.server.listen(PORT, () => console.log(`Krikbuzz Live on http://localhost:${PORT}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
