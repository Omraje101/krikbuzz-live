// The same checks that "npm run contract-test" makes on the live link, here on a server of our own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runContract } from '../scripts/contract-test.js';
import { createServer } from '../server/app.js';
import { memoryStore } from '../server/store/memory.js';

test('every endpoint and field of the brief', async () => {
  const app = await createServer({ store: memoryStore(), intervalMs: 200, scoreDelayMs: 50 });
  await new Promise((r) => app.server.listen(0, r));
  try {
    const lines = [];
    const { passed, failed } = await runContract(`http://localhost:${app.server.address().port}`, (line) => lines.push(line));
    assert.equal(failed, 0, lines.join('\n'));
    assert.ok(passed >= 30, `only ${passed} checks`);
  } finally { await app.close(); }
});
