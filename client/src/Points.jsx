import { resultText } from './match.js';

/** My points and my last predictions. picks: from usePredictions. */
export default function Points({ picks, session, onLogin }) {
  const { mine, loadError } = picks;
  return (
    <section className="panel" aria-labelledby="points-title">
      <h2 id="points-title">Your points{session && mine && `: ${mine.points}`}</h2>
      <p className="note">Guess the runs of the next over. The right answer is worth 10 points, one step away 3.</p>
      {!session && <button onClick={() => onLogin()}>Log in to collect points</button>}
      {session && loadError && <p className="error" role="alert">{loadError}</p>}
      {session && !mine && !loadError && <p>Loading your predictions...</p>}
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
