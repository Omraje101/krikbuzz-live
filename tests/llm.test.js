// The limits on AI calls, with a fake AI and a fake clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimits, createLlm } from '../server/llm.js';
import { memoryStore } from '../server/store/memory.js';

const M35 = 'gemini-3.5-flash-lite', M31 = 'gemini-3.1-flash-lite';
const NOON = Date.parse('2026-12-26T12:00:00-08:00'); // Pacific time
const clock = (t = NOON) => { const c = { t, now: () => c.t }; return c; };
/** Calls take() until it refuses. Returns how many were allowed. */
const drain = (limits, model, job) => { let n = 0; while (n < 1000 && limits.take(model, job)) n++; return n; };
const ok = () => Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] });
const request = (job) => ({ job, system: '', data: {}, schema: {}, timeoutMs: 1000 });

test('each minute: commentary stops first, then chat, and Ask always has 4 calls left', () => {
  const c = clock();
  const limits = createLimits({ store: null, now: c.now });
  assert.equal(drain(limits, M31, 'commentary'), 4);
  assert.equal(drain(limits, M31, 'chat'), 5);       // 9 in all
  assert.equal(limits.take(M31, 'commentary'), false);
  assert.equal(drain(limits, M31, 'ask'), 4);        // 13 in all
  assert.equal(drain(limits, M35, 'ask'), 13);       // the other model has its own count
  c.t += 59_999; assert.equal(limits.take(M31, 'ask'), false);
  c.t += 1; assert.equal(drain(limits, M31, 'ask'), 13);
});

test('the minute slides, so the change of a clock minute does not allow a double burst', () => {
  const c = clock(NOON + 59_000);
  const limits = createLimits({ store: null, now: c.now });
  assert.equal(drain(limits, M35, 'ask'), 13);
  c.t += 2000; // a new minute on the clock
  assert.equal(limits.take(M35, 'ask'), false);
});

test('each day: 450 calls, the last 100 only for Ask, and a new day at midnight Pacific time', () => {
  const c = clock(Date.parse('2026-12-26T01:00:00-08:00'));
  const limits = createLimits({ store: null, now: c.now });
  const drainDay = (job) => { let n = 0; while (limits.take(M35, job)) { n++; c.t += 10_000; } return n; };
  assert.equal(drainDay('chat'), 350);
  assert.equal(drainDay('ask'), 100);
  c.t = Date.parse('2026-12-26T23:59:59-08:00'); assert.equal(limits.take(M35, 'ask'), false);
  c.t += 1000; assert.equal(limits.take(M35, 'chat'), true);
});

test('a restart keeps the count, of the day and of the last minute', async () => {
  const c = clock(), store = memoryStore();
  assert.equal(drain(createLimits({ store, now: c.now }), M35, 'chat'), 9);
  const restarted = createLimits({ store, now: c.now });
  await restarted.load();
  assert.deepEqual(restarted.used(), { [M35]: 9, [M31]: 0 });
  assert.equal(restarted.take(M35, 'chat'), false);
  assert.equal(drain(restarted, M35, 'ask'), 4);
});

test('a 429 pauses only that model: for a minute, or until the reset if the day is used up', async () => {
  for (const [quotaId, wait] of [['GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 60_000], ['GenerateRequestsPerDayPerProjectPerModel-FreeTier', 12 * 3600_000]]) {
    const c = clock(), asked = [];
    let refuse = true;
    const llm = createLlm({ apiKey: 'k', now: c.now, fetch: async (url) => {
      const model = url.includes(M35) ? M35 : M31;
      asked.push(model);
      if (model === M35 && refuse) return Response.json({ error: { details: [{ violations: [{ quotaId }] }] } }, { status: 429 });
      return ok();
    } });
    await llm.ask(request('ask'));
    await llm.ask(request('ask'));
    assert.deepEqual(asked, [M35, M31, M31]); // the second question skipped the paused model
    refuse = false;
    c.t += wait - 1; await llm.ask(request('ask'));
    c.t += 1; await llm.ask(request('ask'));
    assert.deepEqual(asked.slice(3), [M31, M35]);
  }
});

test('when both models are full, ask() fails at once and nothing reaches the network', async () => {
  const c = clock();
  let calls = 0;
  const llm = createLlm({ apiKey: 'k', now: c.now, fetch: async () => { calls++; return ok(); } });
  for (let i = 0; i < 18; i++) await llm.ask(request('chat')); // 9 on each model
  await assert.rejects(llm.ask(request('chat')), /AI limit reached/);
  assert.equal(calls, 18);
  await llm.ask(request('ask')); // still room for Ask
  await assert.rejects(llm.ask(request('commentary')), /AI limit reached/); // only 3.1, which is too busy
});
