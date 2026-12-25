// The only file that talks to an AI. Plain fetch, no SDK. Free tier only: billing is never enabled.
// Callers must be ready for ask() to throw, because a timeout or a used-up quota is normal.

// Free-tier speed changes a lot, from 0.5 to over 4 seconds. 3.1 was usually faster when we measured, so it goes first.
const MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
const FIRST_MODEL_MS = 1500; // the first model gets this long, the backup gets the rest of the time
const url = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// Google shows the real free limits only in AI Studio, so these are our own careful ones.
// Chat may use part of the day's calls. The rest is kept for commentary and "Ask the match".
const DAILY = { total: 450, chat: 250 };

// Google starts a new day at midnight Pacific time, so we count by that date too.
const pacificDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export function createLlm({ apiKey, fetch = globalThis.fetch, daily = DAILY, today = pacificDay, firstModelMs = FIRST_MODEL_MS }) {
  let day = '', used = {}; // in memory: after a restart Google's own limit still protects us

  function countCall(purpose) {
    if (day !== today()) { day = today(); used = { total: 0 }; }
    if (used.total >= daily.total || (used[purpose] ?? 0) >= (daily[purpose] ?? Infinity)) throw new Error('daily AI limit reached');
    used.total++;
    used[purpose] = (used[purpose] ?? 0) + 1;
  }

  /** One call to one model. Returns the JSON answer, or throws. Error messages never contain the data. */
  async function callModel(model, signal, { purpose, system, data, schema, maxTokens = 100 }) {
    countCall(purpose);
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
            temperature: 0, maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'minimal' },
            responseMimeType: 'application/json', responseJsonSchema: schema,
          },
        }),
      });
      body = await res.json();
    } catch (err) {
      throw new Error(err.name === 'TimeoutError' ? 'AI timed out' : 'AI not reachable');
    }
    if (!res.ok) throw new Error(`AI answered HTTP ${res.status}`); // 429 means Google's quota is used up
    const answer = body.candidates?.[0];
    // Google refuses the very worst input by itself. The caller may want to know that.
    if (body.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT'].includes(answer?.finishReason)) {
      throw Object.assign(new Error('AI refused the input'), { refused: true });
    }
    try {
      return JSON.parse(answer.content.parts[0].text);
    } catch {
      throw new Error('AI answer was not valid JSON');
    }
  }

  /**
   * system: our rules. data: anything from users, sent as JSON so it stays apart from the rules.
   * schema: the JSON shape of the answer. Returns that JSON, or throws.
   * If the first model fails or is slow, the backup is asked.
   * timeoutMs is the limit for both together.
   */
  async function ask({ timeoutMs, ...request }) {
    const allTime = AbortSignal.timeout(timeoutMs);
    try {
      return await callModel(MODELS[0], AbortSignal.any([allTime, AbortSignal.timeout(firstModelMs)]), request);
    } catch (err) {
      if (err.refused || allTime.aborted) throw err; // refused is an answer, and with no time left there is no point
      return callModel(MODELS[1], allTime, request);
    }
  }

  return { ask };
}
