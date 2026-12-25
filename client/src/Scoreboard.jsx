import { describe, situation, thisOver } from './match.js';

export default function Scoreboard({ balls, teams }) {
  const ball = balls[0];
  const { score } = ball;
  const over = thisOver(balls);
  const ballsToCome = ball.inningsEnd ? 0 : 6 - over.filter((b) => b.legal).length;

  return (
    <section className="board" aria-labelledby="score-title">
      <h2 id="score-title">{teams[score.batting].name} <span>v {teams[score.bowling].name}</span></h2>

      <div className="score">
        <p>
          <span className="sr-only">{score.runs} runs for {score.wickets} wickets</span>
          <Plates value={`${score.runs}/${score.wickets}`} />
        </p>
        <p className="overs"><strong>{score.overs}</strong> overs</p>
      </div>
      <p className="situation">{situation(ball, teams)}</p>

      <dl className="rates">
        <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
        <div><dt>Target</dt><dd>{score.target ?? 'Not set'}</dd></div>
      </dl>

      <h3>This over</h3>
      <ol className="over">
        {over.map((b) => <li key={b.seq}><Mark ball={b} /><span className="sr-only">{describe(b).text}</span></li>)}
        {Array.from({ length: ballsToCome }, (_, i) => <li key={`empty${i}`} className="mark empty" aria-hidden="true" />)}
      </ol>

      <h3>At the crease</h3>
      {score.batters.length === 0 && <p>All out</p>}
      <ul className="players">
        {score.batters.map((b, i) => (
          <li key={b.name}>
            <span>{b.name}{i === 0 && <em> on strike</em>}</span>
            <span><strong>{b.runs}</strong> ({b.balls}<span className="sr-only"> balls</span>)</span>
          </li>
        ))}
        <li><span>{ball.bowler}</span><em>bowling</em></li>
      </ul>
    </section>
  );
}

// Each digit hangs on its own plate. The key changes with the digit, so only a changed plate drops in.
function Plates({ value }) {
  return (
    <span className="plates" aria-hidden="true">
      {[...value].map((char, i) => (
        <span key={`${i}${char}`} className={char === '/' ? 'slash' : 'plate'}>{char}</span>
      ))}
    </span>
  );
}

export function Mark({ ball }) {
  const { mark, kind } = describe(ball);
  return <span className={`mark ${kind}`} aria-hidden="true">{mark}</span>;
}
