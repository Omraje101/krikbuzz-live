import { Fragment } from 'react';
import { breakText, describe } from './match.js';
import { Mark } from './Scoreboard.jsx';

export default function Feed({ balls }) {
  return (
    <section className="feed" id="feed" tabIndex={-1} aria-labelledby="feed-title">
      <h2 id="feed-title">Ball by ball</h2>
      <ol>
        {balls.map((ball) => (
          <Fragment key={ball.seq}>
            {/* Newest first, so "End of over" sits above the ball that ended it. */}
            {breakText(ball) && <li className="break">{breakText(ball)}</li>}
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
    <li className={`row ${kind}`}>
      <span className="label">{ball.label}</span>
      <Mark ball={ball} />
      <div>
        <p className="what">{text}</p>
        <p className="who">{ball.bowler} to {ball.striker}</p>
      </div>
      <span className="after">{ball.score.runs}/{ball.score.wickets}</span>
      {ball.commentary && (
        <p className="commentary">
          {ball.commentary} {ball.commentaryBy === 'ai' && <span className="by" title="Written by AI from the ball's data, checked by code">AI</span>}
        </p>
      )}
    </li>
  );
}
