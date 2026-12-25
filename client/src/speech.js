// Speech to text with what the browser already has. No service of ours: Chrome sends the sound to Google, Safari to Apple.
export const SpeechRecognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null; // null: not supported

const PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Allow it in your browser settings, or type your question.',
  'service-not-allowed': 'This browser does not allow speech here. Please type your question.',
  'audio-capture': 'No microphone was found. Please type your question.',
  'no-speech': 'Nothing was heard. Try again, or type your question.',
  network: 'Speech needs the internet. Please type your question.',
  aborted: '', // we stopped it ourselves
};

/** Listens for one sentence. onText(text) if something was understood, then always onEnd(problem), '' if all is well. Returns a function that stops. */
export function listen({ Recognition = SpeechRecognition, lang, onText, onEnd }) {
  const recognition = new Recognition();
  recognition.lang = lang;
  let problem = '';
  recognition.onresult = (event) => onText(event.results[0][0].transcript.trim());
  recognition.onerror = (event) => { problem = PROBLEMS[event.error] ?? 'Speech did not work. Please type your question.'; };
  recognition.onend = () => onEnd(problem); // the browser sends this after a result, after an error and after stopping
  recognition.start();
  return () => recognition.abort();
}
