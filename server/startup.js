// The few things that must be done before the server listens. Each one is timed and may not hang.
// Stopping with an error is better than hanging: Render then starts the app again.

const STEP_MS = 30_000;  // the longest one step may take
const TOTAL_MS = 60_000; // the longest all of them may take together

const logError = (text) => console.error(text);

export function createStartup({ stepMs = STEP_MS, totalMs = TOTAL_MS, exit = process.exit, log = console.log, error = logError } = {}) {
  const started = performance.now();
  const since = (t) => `${Math.round(performance.now() - t)} ms`;
  let current = 'nothing yet';

  const totalTimer = setTimeout(() => {
    error(`startup took over ${totalMs} ms, stuck at: ${current}`);
    exit(1);
  }, totalMs);

  /** Runs one essential step. If it fails or takes too long, the whole app stops. */
  async function step(name, work) {
    current = name;
    const from = performance.now();
    let timer;
    const tooLong = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${stepMs} ms`)), stepMs);
    });
    try {
      const result = await Promise.race([work(), tooLong]);
      log(`startup: ${name} took ${since(from)}`);
      return result;
    } catch (err) {
      // Only the error's name and message, with any connection string removed: it contains a password.
      error(`startup failed at: ${name}, after ${since(from)}. ${err.name}: ${err.message.replace(/mongodb(\+srv)?:\/\/\S+/g, '(hidden)')}`);
      exit(1);
      throw err; // only reached in tests, where exit is a fake
    } finally {
      clearTimeout(timer);
    }
  }

  function done() {
    clearTimeout(totalTimer);
    log(`startup: listening after ${since(started)}`);
  }

  return { step, done };
}
