import { useMatch } from './useMatch.js';
import Scoreboard from './Scoreboard.jsx';
import Feed from './Feed.jsx';

const STATUS_TEXT = { loading: 'Connecting', live: 'Live', reconnecting: 'Reconnecting...', error: 'Not connected' };

export default function App() {
  const { status, match, balls, spoken, retryNow } = useMatch('demo');

  return (
    <>
      <a className="skip" href="#feed">Skip to ball by ball</a>
      <header className="top">
        <h1>Krikbuzz Live</h1>
        <p className={`status ${status}`}>{STATUS_TEXT[status]}</p>
      </header>

      <main>
        {status === 'reconnecting' && (
          <div className="notice">
            <p>Reconnecting... The score may be behind. Missed balls will fill in.</p>
            <button onClick={retryNow}>Try now</button>
          </div>
        )}
        {balls.length > 0
          ? <div className="columns"><Scoreboard balls={balls} teams={match.teams} /><Feed balls={balls} /></div>
          : <Placeholder status={status} match={match} retryNow={retryNow} />}
      </main>

      <footer>Demo match between invented teams. It starts again when it ends.</footer>

      {/* Always on the page, because screen readers only notice changes inside an existing region. */}
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </>
  );
}

function Placeholder({ status, match, retryNow }) {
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
        <p>The score appears here with the first ball.</p>
      </div>
    );
  }
  return <div className="placeholder"><h2>Loading the match...</h2></div>;
}
