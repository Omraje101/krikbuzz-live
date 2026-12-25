import { useEffect, useRef, useState } from 'react';
import { connectToMatch } from './connection.js';
import { addBall, announcement } from './match.js';

/** Connects to a match and gives the page everything it needs to draw. */
export function useMatch(matchId) {
  const [status, setStatus] = useState('loading'); // loading | live | reconnecting | error
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);          // newest first
  const [spoken, setSpoken] = useState('');        // text for screen readers
  const connection = useRef(null);

  useEffect(() => {
    const c = connectToMatch({
      base: window.location.origin,
      matchId,
      onMatch: setMatch,
      onStatus: setStatus,
      onReset: () => setBalls([]),
      onBall: (ball, { replayed }) => {
        setBalls((old) => addBall(old, ball));
        const text = announcement(ball);
        if (text && !replayed) setSpoken(text); // don't read out old balls after a reconnect
      },
    });
    connection.current = c;
    // The browser often knows about a lost network before the socket does.
    window.addEventListener('offline', c.retry);
    window.addEventListener('online', c.retryNow);
    return () => {
      window.removeEventListener('offline', c.retry);
      window.removeEventListener('online', c.retryNow);
      c.stop();
    };
  }, [matchId]);

  return { status, match, balls, spoken, retryNow: () => connection.current.retryNow() };
}
