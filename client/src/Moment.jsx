import { useEffect, useState } from 'react';
import { describe, momentText, SWEEP_MS, SWEEP_WAIT_MS } from './match.js';

/** true if the fan asked their device for less motion. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * SIX or OUT, wiped over the picture. ball: the last LIVE ball; a replayed ball never comes here.
 * latest: the number of the newest ball. When it changes the wipe goes away at once, so it never hides a new score.
 */
export default function Moment({ ball, card, latest }) {
  const [shown, setShown] = useState(null); // { seq, kind, text }

  useEffect(() => {
    const kind = ball && describe(ball).kind;
    if (!SWEEP_WAIT_MS[kind] || calm() || document.hidden) return;
    const next = { seq: ball.seq, kind, text: momentText(ball, card) }; // the card has this ball already
    const timer = setTimeout(() => setShown(next), SWEEP_WAIT_MS[kind]);
    return () => clearTimeout(timer);
  }, [ball]);

  if (!shown || shown.seq !== latest) return null;
  // aria-hidden: a wicket is announced in words, and a six is in the feed.
  return (
    <div key={shown.seq} className={`moment ${shown.kind}`} style={{ '--sweep': `${SWEEP_MS}ms` }} aria-hidden="true">
      <div onAnimationEnd={() => setShown(null)}>
        <strong>{shown.kind === 'six' ? 'SIX' : 'OUT'}</strong>
        <p>{shown.text}</p>
      </div>
    </div>
  );
}
