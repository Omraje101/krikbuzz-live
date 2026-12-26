import { Fragment } from 'react';
import { breakText, describe } from './match.js';
import { Mark } from './Scoreboard.jsx';
import Summary, { Ai } from './Summary.jsx';

/** wide: on a wide screen the list scrolls by itself, so the scorecard under it is not buried below 150 balls. */
export default function Feed({ balls, wide }) {
  return (
    <section className="feed" aria-labelledby="feed-title">
      <h2 id="feed-title">Ball by ball</h2>
      <ol tabIndex={wide ? 0 : undefined} aria-labelledby="feed-title">
        {balls.map((ball) => (
          <Fragment key={ball.seq}>
            {/* Newest first, so "End of over" sits above the ball that ended it. */}
            {breakText(ball) && <li className="break">{breakText(ball)}{ball.summary && <Summary summary={ball.summary} />}</li>}
            <FeedRow ball={ball} />
          </Fragment>
        ))}
      </ol>
    </section>
  );
}

function FeedRow({ ball }) {
  const { kind, text } = describe(ball);
  return (
    <li className={`row ${kind} ${ball.score.batting.toLowerCase()}`}>
      <span className="label">{ball.label}</span>
      <Mark ball={ball} />
      <div>
        <p className="what">{text}</p>
        <p className="who">{ball.bowler} to {ball.striker}</p>
      </div>
      <span className="after">{ball.score.runs}/{ball.score.wickets}</span>
      {ball.commentary && (
        <p className="commentary">
          {ball.commentary} {ball.commentaryBy === 'ai' && <Ai />}
        </p>
      )}
    </li>
  );
}
