import { createServer } from './app.js';
import { createLlm } from './llm.js';
import { createStartup } from './startup.js';
import { memoryStore } from './store/memory.js';
import { mongoStore } from './store/mongo.js';

const { MONGODB_URI, MONGODB_DB, PORT = 4000, NODE_ENV, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, GEMINI_API_KEY, RENDER } = process.env;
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
if (!GEMINI_API_KEY) console.warn('No GEMINI_API_KEY: chat uses the word list, Ask uses keywords, no new commentary or summaries');

const startup = createStartup();
const store = MONGODB_URI ? await mongoStore(MONGODB_URI, MONGODB_DB, startup.step) : memoryStore();
const app = await createServer({
  store,
  step: startup.step,
  intervalMs: 2500, // the brief needs at least one ball every 3 s; this leaves some slack
  jwtSecret: JWT_SECRET || undefined,
  admin: ADMIN_EMAIL && ADMIN_PASSWORD ? { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } : null,
  llm: GEMINI_API_KEY ? createLlm({ apiKey: GEMINI_API_KEY, store }) : null,
  // Render sets RENDER. Requests there pass three proxies, and each adds an address to the END of
  // X-Forwarded-For, so the caller is third from the end. Found by testing the live link: with 1 the login limit
  // never worked. Too high would be worse, because callers could then type in a fake address.
  trustProxy: RENDER ? 3 : false,
});
app.server.listen(PORT, () => {
  startup.done();
  console.log(`Krikbuzz Live on http://localhost:${PORT}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
