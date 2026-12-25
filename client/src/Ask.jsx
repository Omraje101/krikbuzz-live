import { useState } from 'react';
import { post } from './api.js';

// The same list as EXAMPLES in server/ask.js.
const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Who is the best bowler?', 'How did the last wicket fall?'];
const MAX_LENGTH = 300;

/** Works with and without a login. The answer comes whole from the server, this page adds nothing to it. */
export default function Ask({ matchId, session }) {
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(null); // { question, answer } or { question, error }
  const length = text.trim().length;

  async function ask(question) {
    if (asking || !question || question.length > MAX_LENGTH) return;
    setAsking(true);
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
          <input id="ask-text" value={text} autoComplete="off" enterKeyHint="send" aria-invalid={length > MAX_LENGTH}
            onChange={(e) => setText(e.target.value)} />
          {/* aria-disabled, not disabled, so the button keeps keyboard focus while it waits. */}
          <button aria-disabled={asking || length === 0 || length > MAX_LENGTH}>Ask</button>
        </div>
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
