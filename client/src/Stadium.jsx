import { useEffect, useRef, useState } from 'react';
import { describe } from './match.js';
import { createStadium } from './stadium.js';
import { calm } from './Moment.jsx';

/**
 * The picture behind the score. It is only decoration: it starts after the score is on screen, and if anything goes
 * wrong it takes itself away and leaves the dark background.
 * time: see dayOf in story.js. batting: PUN or CHE. liveBall: the last ball that came live, never a replayed one.
 */
export default function Stadium({ time, batting, liveBall }) {
  const canvas = useRef(null);
  const stadium = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // An error in an effect would take the whole page down, so every call to the drawing goes through here.
  function safely(draw) {
    try { draw(); } catch (err) { console.error('The stadium stopped:', err); setFailed(true); }
  }

  useEffect(() => {
    let timer;
    // The next frame shows the score. Only after that frame is the stadium painted.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => safely(() => {
        stadium.current = createStadium(canvas.current, { calm: calm() });
        setReady(true);
      }));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      stadium.current?.destroy();
      stadium.current = null;
    };
  }, []);

  useEffect(() => { if (ready) safely(() => stadium.current.set(time, batting === 'PUN' ? 0 : 1)); }, [ready, time, batting]);

  useEffect(() => {
    if (!liveBall) return;
    const { kind } = describe(liveBall);
    safely(() => stadium.current?.play(kind === 'extra' || kind === 'dot' ? 'run' : kind, liveBall.runs.total, liveBall.seq));
  }, [liveBall]);

  return failed ? null : <canvas ref={canvas} className={ready ? 'stadium ready' : 'stadium'} aria-hidden="true" />;
}
