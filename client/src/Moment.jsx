import { useEffect, useState } from 'react';
import { describe, momentText } from './match.js';

/** true if the fan asked their device for less motion. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Time to see the ball land and the first fireworks, or the stumps fall, but less than the 2.5 s to the next ball. See ballAt in stadium.js.
const WAIT_MS = { six: 2200, wicket: 1150 };

/** SIX or OUT, wiped over the picture for 1.4 seconds. ball: the last LIVE ball. A replayed ball never comes here. */
export default function Moment({ ball, card }) {
  const [shown, setShown] = useState(null); // { seq, kind, text }

  useEffect(() => {
    const kind = ball && describe(ball).kind;
    if (!WAIT_MS[kind] || calm() || document.hidden) return;
    const next = { seq: ball.seq, kind, text: momentText(ball, card) }; // the card has this ball already
    const timer = setTimeout(() => setShown(next), WAIT_MS[kind]);
    return () => clearTimeout(timer);
  }, [ball]);

  if (!shown) return null;
  // aria-hidden: a wicket is announced in words, and a six is in the feed.
  return (
    <div key={shown.seq} className={`moment ${shown.kind}`} aria-hidden="true">
      <div onAnimationEnd={() => setShown(null)}>
        <strong>{shown.kind === 'six' ? 'SIX' : 'OUT'}</strong>
        <p>{shown.text}</p>
      </div>
    </div>
  );
}
