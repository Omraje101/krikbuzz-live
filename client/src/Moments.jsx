import { TEAMS } from '../../server/teams.js';

const SHOWN = 12;

/** Wickets, sixes and fifties, newest first, in a row that moves sideways. onPick(ball): show its over in the feed. */
export default function Moments({ moments, onPick }) {
  return (
    <section className="moments" aria-labelledby="moments-title">
      <h2 id="moments-title">Big moments</h2>
      {moments.length === 0 && <p>Wickets, sixes and fifties will show up here.</p>}
      <ul>
        {moments.slice(0, SHOWN).map(({ id, kind, title, text, ball }) => (
          <li key={id}>
            <button className={kind} onClick={() => onPick(ball)}>
              <strong>{title}</strong>
              <span>{text}</span>
              <small>{TEAMS[ball.score.batting].name.split(' ')[0]}, over {ball.over}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
