import { useEffect, useRef } from 'react';
import { BUCKETS, ballsToCome, isBeforeMatch, lockText, pointsText, questionText } from './picks.js';

/**
 * "Next over: how many runs?" On a phone it is always at the bottom of the screen, on a computer beside the score.
 * picks: from usePredictions. ball: the latest ball, or undefined before the match. over: the balls of the current over.
 */
export default function PredictBar({ picks, ball, over, away, isLoggedIn }) {
  const { next, pick, choice, sending, problem, result } = picks;
  const bar = useRef(null);
  const isOpen = !away && next && !pick;

  // The button that was pressed is gone after each step. Keep the keyboard in the bar instead of losing it.
  const step = choice ? 'confirm' : isOpen ? 'choose' : 'done';
  const before = useRef(step);
  useEffect(() => {
    if (before.current !== step && before.current === 'confirm' && document.activeElement === document.body) bar.current.focus({ preventScroll: true });
    before.current = step;
  }, [step]);

  let title, side;
  if (away) [title, side] = ['Predictions need the internet', ''];
  else if (result) [title, side] = [pointsText(result.points), `Over ${result.over} went for ${result.runs}`];
  else if (!next) [title, side] = ['Last over of the match', 'Next pick: next match'];
  else if (pick) [title, side] = [`You said ${pick.bucket} for over ${pick.over}`, 'Saved'];
  else if (choice) [title, side] = [`${choice.bucket} runs in over ${next.over}?`, lockText(ball, over)];
  else [title, side] = [questionText(ball, next), lockText(ball, over)];

  return (
    <section className="predict" ref={bar} tabIndex={-1} aria-labelledby="predict-title">
      <div className="ask-line"><h2 id="predict-title">{title}</h2><p>{side}</p></div>
      {isOpen && !choice && (
        <>
          <div className="buckets">
            {BUCKETS.map((bucket) => <button key={bucket} onClick={() => picks.choose(bucket)}>{bucket}<span className="sr-only"> runs</span></button>)}
          </div>
          {!problem && !isBeforeMatch(ball) && <div className="ticks" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < ballsToCome(ball, over) ? 'left' : ''} />)}
          </div>}
        </>
      )}
      {isOpen && choice && (
        <>
          <p>You can't change it afterwards.</p>
          <div className="buckets two">
            <button className="yes" autoFocus aria-disabled={sending} onClick={picks.confirm}>{sending ? 'Sending...' : isLoggedIn ? 'Send pick' : 'Log in to send'}</button>
            <button onClick={picks.goBack}>Go back</button>
          </div>
        </>
      )}
      {problem && <p role="alert"><strong>{problem}</strong></p>}
      {/* Always on the page, because screen readers only notice changes inside an existing region. */}
      <p className="sr-only" role="status">
        {result ? `${pointsText(result.points)}. Over ${result.over} went for ${result.runs}.` : pick ? `Your pick for over ${pick.over} is ${pick.bucket} runs.` : ''}
      </p>
    </section>
  );
}
