import { useEffect, useRef, useState } from 'react';
import { post } from './api.js';
import { isInstalledApp, listen, SpeechRecognition } from './speech.js';

// The same list as EXAMPLES in server/ask.js.
const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Who is the best bowler?', 'How did the last wicket fall?'];
const MAX_LENGTH = 300;

/** Works with and without a login. The answer comes whole from the server, this page adds nothing to it. */
export default function Ask({ matchId, session }) {
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(null); // { question, answer } or { question, error }
  const [listening, setListening] = useState(false);
  const [micNote, setMicNote] = useState({}); // { text } after words were heard, { problem } if not
  const [hasMic, setHasMic] = useState(SpeechRecognition !== null);
  const speech = useRef(null);
  const input = useRef(null);
  const length = text.trim().length;

  useEffect(() => () => speech.current?.cancel(), []); // leaving the match turns the microphone off

  function speak() {
    if (listening) return speech.current.stop();
    setMicNote({});
    setListening(true);
    speech.current = listen({
      lang: navigator.language.startsWith('hi') ? 'hi-IN' : 'en-IN',
      installed: isInstalledApp(),
      onEnd: (result) => {
        setListening(false);
        setMicNote(result);
        if (result.never) setHasMic(false);
        if (result.text) { setText(result.text); input.current.focus(); } // only into the box: the fan checks it and taps Ask
      },
    });
  }

  async function ask(question) {
    if (asking || !question || question.length > MAX_LENGTH) return;
    setAsking(true);
    setMicNote({});
    setAsked(null);
    try {
      const { answer } = await post(`/api/matches/${matchId}/ask`, { question }, session?.token);
      setAsked({ question, answer });
    } catch (err) {
      setAsked({ question, error: err.message });
    }
    setAsking(false);
  }

  return (
    <section className="panel ask" aria-labelledby="ask-title">
      <h2 id="ask-title">Ask the match</h2>
      <form onSubmit={(event) => { event.preventDefault(); ask(text.trim()); }}>
        <label htmlFor="ask-text">Your question, in English, Hindi or Hinglish</label>
        <div className="compose">
          <input id="ask-text" ref={input} value={text} autoComplete="off" enterKeyHint="send" aria-invalid={length > MAX_LENGTH}
            onChange={(e) => setText(e.target.value)} />
          {hasMic && (
            <button type="button" className="quiet mic" aria-pressed={listening} aria-label="Speak your question" onClick={speak}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          )}
          {/* aria-disabled, not disabled, so the button keeps keyboard focus while it waits. */}
          <button aria-disabled={asking || length === 0 || length > MAX_LENGTH}>Ask</button>
        </div>
        {SpeechRecognition && (
          <p role="status">
            {listening && 'Listening. Say your question.'}
            {micNote.text && 'Tap Ask to send, or edit first'}
            {micNote.problem && <span className="error">{micNote.problem}</span>}
          </p>
        )}
        {length > MAX_LENGTH && <p className="error">Please keep it under {MAX_LENGTH} characters</p>}
      </form>
      <ul className="examples" aria-label="Example questions">
        {EXAMPLES.map((question) => (
          <li key={question}><button className="quiet" aria-disabled={asking} onClick={() => { setText(question); ask(question); }}>{question}</button></li>
        ))}
      </ul>
      {/* Always on the page, because screen readers only notice changes inside an existing region. */}
      <div className="answer" role="status">
        {asking && <p>Looking through the match...</p>}
        {asked && <p className="asked">{asked.question}</p>}
        {asked?.answer && <p>{asked.answer}</p>}
        {asked?.error && <p className="error">{asked.error}</p>}
      </div>
    </section>
  );
}
