// Checks the database with one throwaway ball. Usage: npm run check-db
import { randomUUID } from 'node:crypto';
import { mongoStore } from '../server/store/mongo.js';

const { MONGODB_URI, MONGODB_DB } = process.env;
if (!MONGODB_URI || !MONGODB_DB) {
  console.error('Set MONGODB_URI and MONGODB_DB in .env first');
  process.exit(1);
}

// Say what is wrong without printing the raw error, which can contain parts of the connection string.
function reason(err) {
  if (err.code === 8000 || err.code === 18 || /auth/i.test(err.message)) return 'PASSWORD: the user name or password is wrong';
  if (err.name === 'MongoParseError' || /ENOTFOUND|querySrv|Invalid URL/i.test(err.message)) return 'CONNECTION STRING: it is badly written, or that cluster does not exist';
  if (err.name === 'MongoServerSelectionError') return 'IP ACCESS LIST: Atlas did not let this computer connect (or the network blocks it)';
  return `OTHER: ${err.name} ${err.code ?? ''}`;
}
const step = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) process.exitCode = 1; };

let store;
const matchId = `check-db-${randomUUID()}`; // its own match id, so real balls are never touched
try {
  store = await mongoStore(MONGODB_URI, MONGODB_DB);
  step(`connected, database "${MONGODB_DB}"`, true);
  const ball = { type: 'ball', matchId, seq: 1, loop: 1, ts: Date.now() };
  step('saved a ball', await store.insertBall(ball));
  step('refused a second ball with the same seq', (await store.insertBall({ ...ball, ts: 0 })) === false);
  const back = await store.ballsSince(matchId, 0);
  step('read it back unchanged', back.length === 1 && back[0].ts === ball.ts);
} catch (err) {
  console.error('FAIL', reason(err));
  process.exitCode = 1;
} finally {
  if (store) {
    await store.deleteLoopsBefore(matchId, 2);
    step('cleaned up', (await store.ballsSince(matchId, 0)).length === 0);
    await store.close();
  }
}
