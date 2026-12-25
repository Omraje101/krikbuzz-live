import { useState } from 'react';
import { post } from './api.js';
import { useMatch } from './useMatch.js';
import Scoreboard from './Scoreboard.jsx';
import Ask from './Ask.jsx';
import Chat from './Chat.jsx';
import Scorecard from './Scorecard.jsx';
import Predict from './Predict.jsx';
import Leaderboard from './Leaderboard.jsx';
import Feed from './Feed.jsx';
import { thisOver, timeText } from './match.js';

export default function MatchView({ matchId, session, onLogin, onLoggedOut }) {
  const {
    status, match, balls, spoken, saved, cardError, loadCard, board, boardError, loadBoard, messages, chatError, loadChat, addMessage, retryNow,
  } = useMatch(matchId);
  const label = statusText(status, match, balls);
  const away = status === 'error' || (status === 'reconnecting' && !navigator.onLine);
  // Said wherever a saved score is shown while we are not live, so nobody takes an old score for the current one.
  const updated = saved && `Last updated ${timeText(saved.savedAt)}`;
  const age = !saved ? null : away ? `Offline. ${updated}` : status !== 'live' || cardError ? `${updated}. Getting the latest score...` : null;
  const card = <Scorecard saved={saved} age={age} error={cardError} retry={loadCard} />;
  const isAdmin = session?.user.role === 'admin'; // only decides what to show; the server checks every request

  const panels = match && (
    <>
      <Predict ball={balls[0]} over={balls.length ? thisOver(balls) : []} {...{ matchId, board, session, onLogin, onLoggedOut }} />
      <Leaderboard board={board} error={boardError} retry={loadBoard} userId={session?.user.id} />
    </>
  );

  const talk = match && (
    <>
      <Ask matchId={matchId} session={session} />
      <Chat error={chatError} retry={loadChat} {...{ matchId, messages, addMessage, session, onLogin, onLoggedOut }} />
    </>
  );

  return (
    <>
      <p className={`status ${label === 'Live' ? 'live' : ''}`}>{away && saved ? age : label}</p>
      {status === 'reconnecting' && (
        <div className="notice">
          <p>Reconnecting... The score may be behind. Missed balls will fill in.</p>
          <button onClick={retryNow}>Try now</button>
        </div>
      )}
      {label === 'Finished' && isAdmin && (
        <div className="notice">
          <p>This match has finished.</p>
          <StartMatch label="Start again" matchId={matchId} token={session.token} onLoggedOut={onLoggedOut} />
        </div>
      )}
      {balls.length > 0
        ? (
          <div className="columns">
            <div className="side"><Scoreboard balls={balls} teams={match.teams} />{panels}</div>
            <div>{talk}{card}<Feed balls={balls} /></div>
          </div>
        )
        : <><Placeholder {...{ status, match, retryNow, isAdmin, session, onLoggedOut }} saved={saved} />{status !== 'live' && saved && card}{panels}{talk}</>}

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

function Placeholder({ status, match, retryNow, isAdmin, session, onLoggedOut, saved }) {
  if (saved && status !== 'live') {
    return (
      <div className="notice">
        <p>{status === 'error' ? 'You are offline. This is the scorecard saved on this device. It catches up by itself.' : 'Loading the match...'}</p>
        {status === 'error' && <button onClick={retryNow}>Try now</button>}
      </div>
    );
  }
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
        {match.status === 'upcoming' && isAdmin && (
          <StartMatch label="Start match" matchId={match.id} token={session.token} onLoggedOut={onLoggedOut} />
        )}
      </div>
    );
  }
  return <div className="placeholder"><h2>Loading the match...</h2></div>;
}

function StartMatch({ label, matchId, token, onLoggedOut }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setError('');
    setBusy(true); // stays busy until the first ball arrives and this button goes away
    try {
      await post(`/api/matches/${matchId}/simulate`, {}, token);
    } catch (err) {
      if (err.status === 401) return onLoggedOut(); // the login has expired
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <>
      <button onClick={start} disabled={busy}>{busy ? 'Starting...' : label}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
