import { useState } from 'react';
import { post } from './api.js';
import { useMatch } from './useMatch.js';
import Scoreboard from './Scoreboard.jsx';
import Feed from './Feed.jsx';

export default function MatchView({ matchId, session, onLoggedOut }) {
  const { status, match, balls, spoken, retryNow } = useMatch(matchId);
  const label = statusText(status, match, balls);

  return (
    <>
      <p className={`status ${label === 'Live' ? 'live' : ''}`}>{label}</p>
      {status === 'reconnecting' && (
        <div className="notice">
          <p>Reconnecting... The score may be behind. Missed balls will fill in.</p>
          <button onClick={retryNow}>Try now</button>
        </div>
      )}
      {balls.length > 0
        ? <div className="columns"><Scoreboard balls={balls} teams={match.teams} /><Feed balls={balls} /></div>
        : <Placeholder {...{ status, match, retryNow, session, onLoggedOut }} />}

      {/* Always on the page, because screen readers only notice changes inside an existing region. */}
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </>
  );
}

function statusText(status, match, balls) {
  if (status === 'loading') return 'Connecting';
  if (status === 'reconnecting') return 'Reconnecting...';
  if (status === 'error') return 'Not connected';
  if (balls.length === 0 && match.status === 'upcoming') return 'Not started';
  if (match.id !== 'demo' && balls[0]?.result) return 'Finished'; // only the demo starts again
  return 'Live';
}

function Placeholder({ status, match, retryNow, session, onLoggedOut }) {
  if (status === 'error') {
    return (
      <div className="placeholder">
        <h2>Can't reach the match</h2>
        <p>Check your internet connection. We keep trying in the background.</p>
        <button onClick={retryNow}>Try now</button>
      </div>
    );
  }
  if (status === 'live' && match.lastSeq === 0) {
    return (
      <div className="placeholder">
        <h2>No balls bowled yet</h2>
        <p>{match.status === 'upcoming' ? 'An admin starts this match. ' : ''}The score appears here with the first ball.</p>
        {/* Hiding the button is only for tidiness. The server checks the role on every request. */}
        {match.status === 'upcoming' && session?.user.role === 'admin' && (
          <StartMatch matchId={match.id} token={session.token} onLoggedOut={onLoggedOut} />
        )}
      </div>
    );
  }
  return <div className="placeholder"><h2>Loading the match...</h2></div>;
}

function StartMatch({ matchId, token, onLoggedOut }) {
  const [text, setText] = useState('Start match');
  const [error, setError] = useState('');

  async function start() {
    setError('');
    setText('Starting...');
    try {
      await post(`/api/matches/${matchId}/simulate`, {}, token); // the first ball then arrives over /ws
    } catch (err) {
      if (err.status === 401) return onLoggedOut(); // the login has expired
      setError(err.message);
      setText('Start match');
    }
  }
  return (
    <>
      <button onClick={start} disabled={text !== 'Start match'}>{text}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
