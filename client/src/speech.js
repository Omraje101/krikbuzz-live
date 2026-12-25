// Speech to text with what the browser already has. No service of ours: Chrome sends the sound to Google, Safari to Apple.
export const SpeechRecognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null; // null: not supported

export const NOT_HEARD = "I didn't catch that. Try again or type your question.";
export const USE_BROWSER = 'Voice works in the browser. Open the site in Chrome, or type your question.';
const PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Allow it in your browser settings, or type your question.',
  'service-not-allowed': 'This browser does not allow speech here. Please type your question.',
  'audio-capture': 'No microphone was found. Please type your question.',
  'no-speech': NOT_HEARD,
  network: 'Speech needs the internet. Please type your question.',
};
const MAX_MS = 15_000; // some phones never answer at all, and then nobody would tell the fan

/** Opened from the home screen, not in a browser tab. There, some phones offer speech but it never gives a result. */
export const isInstalledApp = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/**
 * Listens for one sentence. Calls onEnd exactly once, and never without something to show:
 * onEnd({ text }) if words were understood, otherwise onEnd({ problem, never }). never: trying again can't help.
 * Returns { stop, cancel }: stop uses what was heard so far, cancel ends without calling onEnd.
 */
export function listen({ Recognition = SpeechRecognition, lang, installed = false, maxMs = MAX_MS, onEnd }) {
  const recognition = new Recognition();
  let text = '', error = null, ended = false;

  function end() {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    if (text) return onEnd({ text });
    if (installed) return onEnd({ problem: USE_BROWSER, never: error === 'service-not-allowed' });
    onEnd({ problem: error ? PROBLEMS[error] ?? 'Speech did not work. Please type your question.' : NOT_HEARD, never: false });
  }
  const timer = setTimeout(() => { recognition.abort(); end(); }, maxMs);

  recognition.lang = lang;
  recognition.onresult = (event) => { text = event.results[0][0].transcript.trim(); };
  recognition.onerror = (event) => { if (event.error !== 'aborted') error = event.error; };
  recognition.onend = end; // the browser sends this after a result, after an error and after stopping
  try { recognition.start(); } catch { error = 'failed'; end(); }

  return { stop: () => recognition.stop(), cancel() { ended = true; clearTimeout(timer); recognition.abort(); } };
}
