import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from './api.js';
import { useOnline } from './pwa.js';
import { useMatch } from './useMatch.js';
import { Panel, Tabs, useWide } from './Tabs.jsx';
import Stadium from './Stadium.jsx';
import Moment from './Moment.jsx';
import Scoreboard, { Crease, MiniScore, ThisOver } from './Scoreboard.jsx';
import Ask from './Ask.jsx';
import Chat from './Chat.jsx';
import Scorecard from './Scorecard.jsx';
import Predict from './Predict.jsx';
import Leaderboard from './Leaderboard.jsx';
import Feed from './Feed.jsx';
import RunChart from './RunChart.jsx';
import { ballFromCard, thisOver, timeText } from './match.js';
import { addToOvers } from './overs.js';
import { dayOf } from './story.js';

const TABS = [['live', 'Live'], ['card', 'Scorecard'], ['predict', 'Predict'], ['chat', 'Chat'], ['ask', 'Ask']];

export default function MatchView({ matchId, session, install, newVersion, onLogin, onLoggedOut }) {
  const {
    status, match, balls, whole, wholeError, liveBall, spoken, saved, cardError, loadCard, board, boardError, loadBoard, messages, chatError, loadChat, addMessage, retryNow,
  } = useMatch(matchId);
  const isAdmin = session?.user.role === 'admin'; // only decides what to show; the server checks every request
  const wide = useWide();
  const online = useOnline();
  const [tab, setTab] = useState(null); // null: nothing chosen yet, which shows Live
  const views = useRef(null);
  const [hero, isPast] = usePast();
  const overs = useMemo(() => whole?.reduce(addToOvers, null), [whole]);

  const away = status === 'error' || (status === 'reconnecting' && !online);
  const label = statusText(status, match, balls);
  // Said wherever a saved score is shown while we are not live, so nobody takes an old score for the current one.
  const updated = saved && `Last updated ${timeText(saved.savedAt)}`;
  const age = !saved ? null : away ? `Offline. ${updated}` : status !== 'live' || cardError ? `${updated}. Getting the latest score...` : null;
  const ball = balls[0] ?? ballFromCard(saved?.card);

  // Opened without internet: the saved scorecard is what there is to see, so start there.
  const onlySaved = status === 'error' && saved && balls.length === 0;
  useEffect(() => { if (onlySaved) setTab((chosen) => chosen ?? 'card'); }, [onlySaved]);

  function select(id) {
    setTab(id);
    views.current.scrollIntoView(); // on a phone the score fills the screen, so go to the view that was chosen
  }
  const panel = { tabbed: !wide, selected: tab ?? 'live' };
  const statusLine = <p className={`status ${label === 'Live' ? 'live' : ''}`}>{away && saved ? age : label}</p>;
  const batting = ball?.score.batting ?? 'PUN';
  const chart = <RunChart overs={overs} error={wholeError} />;
  const isVisible = (id) => wide || id === panel.selected;

  return (
    // The class sets the team colours: see .batting-CHE in styles.css.
    <div className={`match batting-${batting}`}>
      <section className="hero" id="match" tabIndex={-1} ref={hero} aria-label="Score">
        {(ball || status === 'live') && <Stadium time={ball ? dayOf(ball.score) : 0} batting={batting} liveBall={liveBall} />}
        <div className="notices">
          {newVersion && (
            <div className="notice" role="status">
              <p>A new version of this page is ready.</p>
              <button onClick={() => window.location.reload()}>Update</button>
            </div>
          )}
          {status === 'reconnecting' && (
            <div className="notice">
              <p>{away ? 'You are offline.' : 'Reconnecting...'} The score may be behind. Missed balls will fill in.</p>
              <button onClick={retryNow}>Try now</button>
            </div>
          )}
          {onlySaved && (
            <div className="notice">
              <p>You are offline. This is the last score saved on this device. It catches up by itself.</p>
              <button onClick={retryNow}>Try now</button>
            </div>
          )}
          {label === 'Finished' && isAdmin && (
            <div className="notice">
              <p>This match has finished.</p>
              <StartMatch label="Start again" matchId={matchId} token={session.token} onLoggedOut={onLoggedOut} />
            </div>
          )}
        </div>
        {ball ? <Scoreboard ball={ball}>{statusLine}</Scoreboard> : statusLine}
        <Moment ball={liveBall} card={saved?.card} latest={ball?.seq} />
      </section>
      {ball && <MiniScore ball={ball} shown={isPast} />}

      {/* On a phone one view is shown at a time, under the tabs. On a wide screen these are columns. */}
      <div className="columns" ref={views}>
        {!wide && <Tabs tabs={TABS} selected={panel.selected} select={select} />}
        <div className="left">
          <p className="simulated">
            Simulated match, invented players.
            {install && <button className="link" onClick={install}>Install app</button>}
          </p>
          <Panel id="predict" {...panel}>
            {away && <Offline>Predictions need the internet.</Offline>}
            {match
              ? <Predict ball={balls[0]} over={balls.length ? thisOver(balls) : []} {...{ matchId, board, session, onLogin, onLoggedOut }} />
              : <Waiting away={away} />}
            {match && <Leaderboard board={board} error={boardError} retry={loadBoard} userId={session?.user.id} />}
          </Panel>
        </div>
        <div className="middle">
          <Panel id="live" {...panel}>
            {balls.length > 0
              ? <><ThisOver balls={balls} />{chart}<Crease ball={balls[0]} /><Feed balls={balls} wide={wide} /></>
              : <NoBalls {...{ status, match, retryNow, isAdmin, session, onLoggedOut, saved }} />}
          </Panel>
          <Panel id="card" {...panel}><Scorecard saved={saved} age={age} error={cardError} retry={loadCard} offline={away}>
            {/* On a wide screen the chart on Live is already in view. */}
            {(!wide || balls.length === 0) && overs && chart}
          </Scorecard></Panel>
        </div>
        <div className="right">
          <Panel id="ask" {...panel}>
            {away && <Offline>Questions need the internet.</Offline>}
            {match ? <Ask matchId={matchId} session={session} /> : <Waiting away={away} />}
          </Panel>
          <Panel id="chat" {...panel}>
            {away && <Offline>Chat needs the internet.</Offline>}
            {match
              ? <Chat visible={isVisible('chat')} error={chatError} retry={loadChat} {...{ matchId, messages, addMessage, session, onLogin, onLoggedOut }} />
              : <Waiting away={away} />}
          </Panel>
        </div>
      </div>

      {/* Always on the page, because screen readers only notice changes inside an existing region. */}
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </div>
  );
}

/** Gives [ref, isPast]. isPast: the element with this ref has been scrolled away, except for its last 60 pixels. */
function usePast() {
  const element = useRef(null);
  const [isPast, setIsPast] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setIsPast(!entries.at(-1).isIntersecting), { rootMargin: '-60px 0px 0px 0px' });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return [element, isPast];
}

const Offline = ({ children }) => <p className="offline">You are offline. {children}</p>;
const Waiting = ({ away }) => (away ? null : <p className="offline">Connecting...</p>);

function statusText(status, match, balls) {
  if (status === 'loading') return 'Connecting';
  if (status === 'reconnecting') return 'Reconnecting...';
  if (status === 'error') return 'Not connected';
  if (balls.length === 0 && match.status === 'upcoming') return 'Not started';
  if (match.id !== 'demo' && balls[0]?.result) return 'Finished'; // only the demo starts again
  return 'Live';
}

/** What the Live view says before it has a ball to show. */
function NoBalls({ status, match, retryNow, isAdmin, session, onLoggedOut, saved }) {
  if (status === 'error' && saved) return <p className="offline">You are offline. Ball by ball needs the internet. The scorecard is saved on this device.</p>;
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
