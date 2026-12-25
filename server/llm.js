// The only file that talks to an AI. Plain fetch, no SDK. Free tier only: billing is never enabled.
// Callers must be ready for ask() to throw, because a timeout or a used-up quota is normal.

const M35 = 'gemini-3.5-flash-lite', M31 = 'gemini-3.1-flash-lite';
const url = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const SECOND_MODEL_AFTER_MS = 1500; // Google's queue is the slow part, so ask another model instead of only waiting
export const REFUSED = Symbol('refused'); // the answer when Google itself refuses to read the input
const MINUTE = 60_000;

// Google's free limits are 15 calls a minute and 500 a day, separately for each model. We stay below them.
// A job may only start a call while the model has been used less than this, by all jobs together.
// So commentary has to stop first, then chat, and the last 4 calls a minute and 100 a day are always left for Ask.
const JOBS = {
  ask:        { models: [M35, M31], minute: 13, day: 450 },
  chat:       { models: [M35, M31], minute: 9, day: 350 },
  commentary: { models: [M31], minute: 6, day: 300, ownMinute: 4 }, // and never more than 4 a minute by itself
  summary:    { models: [M31], minute: 8, day: 350, ownMinute: 2 }, // 12 in all, so it may go on when commentary has to stop
};

// Google starts a new day at midnight Pacific time.
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

/** Counts the calls of each model. In memory, so checking costs nothing, and copied to the store for the next start. */
export function createLimits({ store, now = Date.now }) {
  const usage = new Map([M35, M31].map((model) => [model, { day: '', used: 0, recent: [], pausedUntil: 0, pausedDay: '' }]));
  const today = () => pacific.format(now());

  function current(model) {
    const u = usage.get(model);
    if (u.day !== today()) { u.day = today(); u.used = 0; }
    // The last 60 seconds, not the clock's minute: 13 calls at 10:59:59 and 13 more at 11:00:00 would be too many.
    u.recent = u.recent.filter((call) => call.at > now() - MINUTE);
    return u;
  }

  /** Counts one call and returns true, or returns false if this job may not call this model now. */
  function take(model, job) {
    const u = current(model);
    const { minute, day, ownMinute = Infinity } = JOBS[job];
    if (now() < u.pausedUntil || u.pausedDay === u.day) return false;
    if (u.used >= day || u.recent.length >= minute) return false;
    if (u.recent.filter((call) => call.job === job).length >= ownMinute) return false;
    const call = { at: now(), job };
    u.used++;
    u.recent.push(call);
    // Not awaited: an answer must not wait for the counting.
    store?.countAiCall(u.day, model, call).catch((err) => console.error('saving the AI call count failed:', err.message));
    return true;
  }

  /** After HTTP 429: Google says we are over a limit, whatever our own count says. */
  function pause(model, dayIsUsedUp) {
    const u = current(model);
    if (dayIsUsedUp) u.pausedDay = u.day;
    else u.pausedUntil = now() + MINUTE;
  }

  /** Adds the calls counted before a restart. */
  async function load() {
    for (const saved of await store.aiUsage(today())) {
      const u = current(saved.model);
      // Calls made since this start may already be in the saved number. Counting a few twice is safe, missing them is not.
      u.used += saved.used;
      u.recent.push(...saved.recent);
    }
  }

  return { take, pause, load, used: () => Object.fromEntries([...usage.keys()].map((model) => [model, current(model).used])) };
}

export function createLlm({ apiKey, store = null, fetch = globalThis.fetch, now = Date.now, secondModelAfterMs = SECOND_MODEL_AFTER_MS }) {
  const limits = createLimits({ store, now });

  /** One call to one model. Returns the JSON answer, or throws. Error messages never contain the data. */
  async function callModel(model, signal, { job, system, data, schema, maxTokens = 100, temperature = 0, isValid = () => true }) {
    if (!limits.take(model, job)) throw new Error('AI limit reached');
    let res, body;
    try {
      res = await fetch(url(model), {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, // a header, so the key is never in a URL
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(data) }] }],
          generationConfig: {
            temperature, maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'minimal' },
            responseMimeType: 'application/json', responseJsonSchema: schema,
          },
        }),
      });
      body = await res.json();
    } catch (err) {
      throw new Error(err.name === 'TimeoutError' ? 'AI timed out' : 'AI not reachable');
    }
    if (res.status === 429) limits.pause(model, /PerDay/i.test(JSON.stringify(body))); // Google names the limit in the answer
    if (!res.ok) throw new Error(`AI answered HTTP ${res.status}`);
    const answer = body.candidates?.[0];
    // Google refuses the very worst input by itself. The caller may want to know that.
    if (body.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT'].includes(answer?.finishReason)) {
      return REFUSED;
    }
    let json;
    try { json = JSON.parse(answer.content.parts[0].text); } catch { throw new Error('AI answer was not valid JSON'); }
    if (!isValid(json)) throw new Error('AI answer has the wrong shape');
    return json;
  }

  /**
   * job: ask, chat, commentary or summary; decides the models and the limits. system: our rules.
   * data: anything from users, sent as JSON so it stays apart from the rules.
   * schema: the JSON shape of the answer. isValid(answer): a last check in code.
   * If the first model fails, or has not answered after 1.5 seconds, the second is asked too. The first valid answer wins.
   */
  async function ask({ timeoutMs, ...request }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const [model, secondModel] = JOBS[request.job].models;
    const first = callModel(model, signal, request);
    if (!secondModel) return first;

    const failedOrSlow = new Promise((resolve) => {
      const timer = setTimeout(resolve, secondModelAfterMs);
      first.then(() => clearTimeout(timer), () => { clearTimeout(timer); resolve(); });
    }); // stays open for ever after a quick good answer, so then the second model is never asked
    const second = failedOrSlow.then(() => callModel(secondModel, signal, request));
    try {
      return await Promise.any([first, second]);
    } catch (both) {
      throw both.errors[0];
    }
  }

  return { ask, loadUsage: limits.load, used: limits.used };
}
