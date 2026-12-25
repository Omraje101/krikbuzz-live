import { useEffect, useState } from 'react';
import { get, post } from './api.js';
import { lockText, nextOver, resultText, sameOver } from './match.js';

const BUCKETS = ['0-5', '6-10', '11+'];

/** ball: the latest ball, or undefined before the match. board: changes after every scored over. */
export default function Predict({ matchId, ball, over, board, session, onLogin, onLoggedOut }) {
  const token = session?.token;
  const [mine, setMine] = useState(null); // { points, predictions }, newest first
  const [loadError, setLoadError] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState(null); // { over, text }

  // A new leaderboard means an over was scored, so my own list has changed too.
  useEffect(() => {
    if (!token) return;
    let current = true; // false once this answer is out of date
    // Everyone gets the new leaderboard in the same instant, so spread the next requests over 1.5 seconds.
    const timer = setTimeout(() => {
      get(`/api/matches/${matchId}/predictions/me`, token).then(
        (data) => { if (current) { setMine(data); setLoadError(''); } },
        (err) => {
          if (!current) return;
          if (err.status === 401) onLoggedOut();
          else setLoadError(err.message);
        },
      );
    }, mine ? Math.random() * 1500 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [matchId, token, board]);

  const next = nextOver(ball);
  const pick = next && mine?.predictions.find((p) => sameOver(p, next));

  async function choose(bucket) {
    if (pick || sending) return;
    setSending(true);
    setProblem(null);
    try {
      const { innings, over: number } = next;
      const { prediction } = await post(`/api/matches/${matchId}/predictions`, { innings, over: number, bucket }, token);
      setMine((old) => ({ points: old?.points ?? 0, predictions: [prediction, ...(old?.predictions ?? [])] }));
    } catch (err) {
      if (err.status === 401) onLoggedOut();
      else setProblem({ over: next, text: err.message });
    }
    setSending(false);
  }

  if (!token) {
    return (
      <section className="panel" aria-labelledby="predict-title">
        <h2 id="predict-title">Predict the next over</h2>
        <p>Guess the runs in the next over. The right answer is worth 10 points, one step away 3.</p>
        <button onClick={onLogin}>Log in to predict</button>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="predict-title">
      <h2 id="predict-title">
        {next ? `Runs in over ${next.over}${next.innings === 2 ? ' of the chase' : ''}?` : 'Predictions'}
      </h2>
      {next ? (
        <>
          <p>{lockText(ball, over)}</p>
          {/* aria-disabled, not disabled: a disabled button would lose keyboard focus after choosing. */}
          <div className="buckets">
            {BUCKETS.map((bucket) => (
              <button key={bucket} aria-pressed={pick?.bucket === bucket} aria-disabled={Boolean(pick) || sending} onClick={() => choose(bucket)}>
                <strong>{bucket}</strong> runs
              </button>
            ))}
          </div>
          {pick && <p>Your pick is {pick.bucket} runs.</p>}
          {problem && sameOver(problem.over, next) && <p className="error" role="alert">{problem.text}</p>}
        </>
      ) : <p>This is the last over. Predictions open again with the next match.</p>}

      <h3>Your points{mine && `: ${mine.points}`}</h3>
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {!mine && !loadError && <p>Loading your predictions...</p>}
      {mine?.predictions.length === 0 && <p>You have not made a prediction yet.</p>}
      <ul className="picks">
        {mine?.predictions.slice(0, 5).map((p) => (
          <li key={`${p.loop}-${p.innings}-${p.over}`}>
            <span>{p.innings === 2 ? 'Chase, over' : 'Over'} {p.over}: you said {p.bucket}</span>
            <span className={p.points ? 'won' : ''}>{resultText(p)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
