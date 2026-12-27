import { TEAMS } from '../../server/teams.js';
import { describe, plural, situation } from './match.js';
import { ballsToCome } from './picks.js';
import { overKey, surname } from './story.js';

/** The score over the stadium. children: the connection status, next to the team's name. */
export default function Scoreboard({ ball, children }) {
  const { score } = ball;
  const value = `${score.runs}/${score.wickets}`;
  return (
    <div className="score">
      <div className="batting">
        <h2>{TEAMS[score.batting].name}<span className="sr-only"> batting against {TEAMS[score.bowling].name}</span></h2>
        {children}
      </div>
      <div className="figure">
        <p>
          <span className="sr-only">{plural(score.runs, 'run')} for {plural(score.wickets, 'wicket')}</span>
          <Digits value={value} />
        </p>
        <p className="overs"><strong>{score.overs}</strong> overs</p>
      </div>
      <p className="situation">{situation(ball, TEAMS)}</p>
      <div className="bars" aria-hidden="true">
        {score.target !== null && <Bar name="Runs made" className="made" part={score.runs / score.target} />}
        <Bar name="Balls used" part={(120 - score.ballsLeft) / 120} />
      </div>
    </div>
  );
}

const Bar = ({ name, className, part }) => (
  <p className={className}>{name} <span><i style={{ width: `${Math.min(1, part) * 100}%` }} /></span></p>
);

/** The score again in one line, at the top of the screen once the big one has scrolled away. */
export function MiniScore({ ball, shown }) {
  const { batting, runs, wickets, overs, target, ballsLeft } = ball.score;
  return (
    <p className={shown ? 'mini shown' : 'mini'} aria-hidden="true">
      {TEAMS[batting].name.split(' ')[0]} {runs}/{wickets} <span>{overs} overs</span>
      {target !== null && !ball.result && <span>{target - runs} off {ballsLeft}</span>}
    </p>
  );
}

/** A small stripe: saffron for the team that is batting, mist for the other one. Always next to the name, so the colour never has to say it alone. */
export const TeamChip = ({ team }) => <span className={`chip ${team.toLowerCase()}`} aria-hidden="true" />;

/** The balls of this over. balls: oldest first, at least one. */
export function ThisOver({ balls }) {
  const ball = balls.at(-1);
  const over = balls.filter((b) => overKey(b) === overKey(ball));

  return (
    <section className="this-over" aria-label="This over">
      <h3>{surname(ball.bowler)} bowling, over {ball.over}</h3>
      <ol className="over">
        {over.map((b) => <li key={b.seq}><Mark ball={b} /><span className="sr-only">{describe(b).text}</span></li>)}
        {Array.from({ length: ballsToCome(ball, over) }, (_, i) => <li key={`empty${i}`} className="mark empty" aria-hidden="true" />)}
      </ol>
      <dl className="rates">
        <div><dt>Run rate</dt><dd>{ball.score.runRate.toFixed(2)}</dd></div>
        {ball.score.target !== null && <div><dt>Target</dt><dd>{ball.score.target}</dd></div>}
      </dl>
    </section>
  );
}

/** The two batters. onBatter({ innings, name }): show the batter's card. */
export function Crease({ ball, onBatter }) {
  const { batters, innings } = ball.score;
  if (batters.length === 0) return null; // all out
  return (
    <section className="crease" aria-label="At the crease">
      {batters.map((b, i) => (
        <button key={b.name} className={i === 0 ? 'on-strike' : ''} data-name={surname(b.name)} onClick={() => onBatter({ innings, name: b.name })}>
          <span className="figures-line"><strong>{b.runs}</strong> <small>off {b.balls}</small></span>
          <span>{b.name}{i === 0 && ', on strike'}</span>
        </button>
      ))}
    </section>
  );
}

// The key is the digit and its place counted from the right, so only a digit that changed rolls in.
function Digits({ value }) {
  return (
    <span className="digits" style={{ '--length': value.length }} aria-hidden="true">
      {[...value].map((char, i) => (
        <span key={`${value.length - i}${char}`} className={char === '/' ? 'slash' : ''}><i>{char}</i></span>
      ))}
    </span>
  );
}

export function Mark({ ball }) {
  const { mark, kind } = describe(ball);
  return <span className={`mark ${kind}`} aria-hidden="true">{mark}</span>;
}
