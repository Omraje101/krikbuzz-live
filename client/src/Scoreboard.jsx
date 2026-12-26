import { TEAMS } from '../../server/teams.js';
import { describe, plural, situation, thisOver } from './match.js';

/** The score itself. On a phone it stays on screen, so it is kept small. children: the connection status. */
export default function Scoreboard({ ball, children }) {
  const { score } = ball;
  return (
    <section className="board" aria-labelledby="score-title">
      <h2 id="score-title">
        <TeamChip team={score.batting} />{TEAMS[score.batting].name} <span>v <TeamChip team={score.bowling} />{TEAMS[score.bowling].name}</span>
      </h2>
      <div className="score">
        <p>
          <span className="sr-only">{plural(score.runs, 'run')} for {plural(score.wickets, 'wicket')}</span>
          <Plates value={`${score.runs}/${score.wickets}`} />
        </p>
        <p className="overs"><strong>{score.overs}</strong> overs</p>
        {children}
      </div>
      <p className="situation">{situation(ball, TEAMS)}</p>
    </section>
  );
}

/** A small painted stripe in the team's colour. Always next to the name, so the colour never has to say it alone. */
export const TeamChip = ({ team }) => <span className={`chip ${team.toLowerCase()}`} aria-hidden="true" />;

/** The balls of this over. balls: newest first, at least one. */
export function ThisOver({ balls }) {
  const ball = balls[0];
  const over = thisOver(balls);
  const ballsToCome = ball.inningsEnd ? 0 : 6 - over.filter((b) => b.legal).length;

  return (
    <section className="board this-over" aria-label="This over">
      <h3>This over</h3>
      <ol className="over">
        {over.map((b) => <li key={b.seq}><Mark ball={b} /><span className="sr-only">{describe(b).text}</span></li>)}
        {Array.from({ length: ballsToCome }, (_, i) => <li key={`empty${i}`} className="mark empty" aria-hidden="true" />)}
      </ol>
    </section>
  );
}

/** The two batters and the bowler. */
export function Crease({ ball }) {
  const { score } = ball;
  return (
    <section className="crease" aria-label="At the crease">
      <h3>At the crease</h3>
      {score.batters.length === 0 && <p>All out</p>}
      <ul className="players">
        {score.batters.map((b, i) => (
          <li key={b.name}>
            <span>{b.name}{i === 0 && <em> on strike</em>}</span>
            <span><strong>{b.runs}</strong> ({b.balls}<span className="sr-only"> {b.balls === 1 ? 'ball' : 'balls'}</span>)</span>
          </li>
        ))}
        <li><span>{ball.bowler}</span><em>bowling</em></li>
      </ul>
      <dl className="rates">
        <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
        <div><dt>Target</dt><dd>{score.target ?? 'Not set'}</dd></div>
      </dl>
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
