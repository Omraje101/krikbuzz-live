import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { post } from './api.js';
import { useOnline } from './pwa.js';
import { useMatch } from './useMatch.js';
import { Panel, Tabs, useWide } from './Tabs.jsx';
import Stadium from './Stadium.jsx';
import Moment from './Moment.jsx';
import Missed from './Missed.jsx';
import BatterCard from './BatterCard.jsx';
import Live from './Live.jsx';
import Race from './Race.jsx';
import Scoreboard, { MiniScore } from './Scoreboard.jsx';
import Ask from './Ask.jsx';
import Chat from './Chat.jsx';
import Scorecard from './Scorecard.jsx';
import PredictBar from './PredictBar.jsx';
import Points from './Points.jsx';
import { usePredictions } from './usePredictions.js';
import Leaderboard from './Leaderboard.jsx';
import { ballFromCard, thisOver, timeText } from './match.js';
import { dayOf, latestOvers } from './story.js';

const TABS = [['live', 'Live'], ['card', 'Scorecard'], ['points', 'Points'], ['chat', 'Chat'], ['ask', 'Ask']];
const SHARED = ['live', 'card']; // on a wide screen only these two take turns

export default function MatchView({ matchId, session, install, newVersion, loggingIn, onLogin, onLoggedOut }) {
  const {
    status, match, balls, whole, wholeError, race, liveBall, missed, clearMissed, spoken, saved, cardError, loadCard, board, boardError, loadBoard, messages, chatError, loadChat, addMessage, retryNow,
  } = useMatch(matchId);
  const isAdmin = session?.user.role === 'admin'; // only decides what to show; the server checks every request
  const wide = useWide();
  const online = useOnline();
  const [tab, setTab] = useState(null); // null: nothing chosen yet, which shows Live
  const [batter, setBatter] = useState(null); // { innings, name }: whose card is open
  const views = useRef(null);
  const [hero, isPast] = usePast();
  const picks = usePredictions({ matchId, ball: balls[0], board, session, loggingIn, onLogin, onLoggedOut });
  // Every ball of this match, oldest first. Until the whole match is here, or after a gap, the newest overs have to do.
  const story = useMemo(() => {
    if (balls.length === 0) return null;
    return whole?.at(-1)?.seq === balls[0].seq ? whole : latestOvers(balls);
  }, [whole, balls]);

  const away = status === 'error' || (status === 'reconnecting' && !online);
  const label = statusText(status, match, balls);
  // Said wherever a saved score is shown while we are not live, so nobody takes an old score for the current one.
  const updated = saved && `Last updated ${timeText(saved.savedAt)}`;
  const age = !saved ? null : away ? `Offline. ${updated}` : status !== 'live' || cardError ? `${updated}. Getting the latest score...` : null;
  const ball = balls[0] ?? ballFromCard(saved?.card);

  // Opened without internet: the saved scorecard is what there is to see, so start there.
  const onlySaved = status === 'error' && saved && balls.length === 0;
  useEffect(() => { if (onlySaved) setTab((chosen) => chosen ?? 'card'); }, [onlySaved]);

  // The same players come back in the next match, but this card was about the old one.
  const loop = saved?.card.loop;
  useEffect(() => setBatter(null), [loop]);

  function select(id) {
    setTab(id);
    if (wide) return;
    // On a phone the score fills the screen. Live begins with it; for the other views go past it.
    if (id === 'live') window.scrollTo(0, 0);
    else views.current.scrollIntoView();
  }
  function seeMissed() {
    clearMissed();
    flushSync(() => setTab('live')); // a hidden view can't be scrolled to, so show it first
    const button = views.current.querySelector('[data-over]');
    button.closest('.feed').scrollIntoView();
    button.focus({ preventScroll: true }); // the button that was pressed is gone
  }
  const selected = wide && !SHARED.includes(tab) ? 'live' : tab ?? 'live';
  const panel = (id) => ({ id, selected, tabbed: !wide || SHARED.includes(id) });
  const statusLine = <p className={`status ${label === 'Live' ? 'live' : ''}`}>{away && saved ? age : label}</p>;
  const batting = ball?.score.batting ?? 'PUN';
  const chart = <Race race={race} error={wholeError} />;
  // Before the first balls are here we don't know which over is next.
  const predict = match && (balls.length > 0 || match.lastSeq === 0)
    && <PredictBar picks={picks} ball={balls[0]} over={balls.length ? thisOver(balls) : []} away={away} isLoggedIn={Boolean(session)} />;
  const tabs = <Tabs tabs={wide ? TABS.filter(([id]) => SHARED.includes(id)) : TABS} selected={selected} select={select} />;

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
        <div className="foot">
          {ball ? <Scoreboard ball={ball}>{statusLine}</Scoreboard> : statusLine}
          {wide && predict}
        </div>
        <Moment ball={liveBall} card={saved?.card} latest={ball?.seq} />
      </section>
      {ball && <MiniScore ball={ball} shown={isPast} />}

      <p className="simulated">
        Simulated match, invented players.
        {install && <button className="link" onClick={install}>Install app</button>}
      </p>
      {/* On a phone one view is shown at a time. On a wide screen there are two columns. */}
      <div className="columns" ref={views}>
        <div className="main">
          {wide && tabs}
          <Panel {...panel('live')}>
            {/* key: a new match starts with every over closed again */}
            {story
              ? <Live key={story[0].loop} balls={story} onBatter={setBatter}>{chart}</Live>
              : <><NoBalls {...{ status, match, retryNow, isAdmin, session, onLoggedOut, saved }} />{onlySaved && race && chart}</>}
          </Panel>
          <Panel {...panel('card')}><Scorecard saved={saved} age={age} error={cardError} retry={loadCard} offline={away} onBatter={setBatter}>{onlySaved && race && chart}</Scorecard></Panel>
        </div>
        <div className="rail">
          <Panel {...panel('ask')}>
            {away && <Offline>Questions need the internet.</Offline>}
            {match ? <Ask matchId={matchId} session={session} /> : <Waiting away={away} />}
          </Panel>
          <Panel {...panel('chat')}>
            {away && <Offline>Chat needs the internet.</Offline>}
            {match
              ? <Chat visible={wide || selected === 'chat'} error={chatError} retry={loadChat} {...{ matchId, messages, addMessage, session, onLogin, onLoggedOut }} />
              : <Waiting away={away} />}
          </Panel>
          <Panel {...panel('points')}>
            {away && <Offline>Points need the internet.</Offline>}
            {match
              ? <><Points {...{ picks, session, onLogin }} /><Leaderboard board={board} error={boardError} retry={loadBoard} userId={session?.user.id} /></>
              : <Waiting away={away} />}
          </Panel>
        </div>
      </div>

      <Missed missed={missed} onSee={seeMissed} onClose={() => { clearMissed(); hero.current.focus({ preventScroll: true }); }} />
      {batter && saved && (
        <BatterCard who={batter} card={saved.card} balls={whole?.[0].loop === saved.card.loop ? whole : null} onClose={() => setBatter(null)} />
      )}

      {/* Always under the thumb. While typing a message or a question the bar makes room. */}
      {!wide && <div className="dock">{!['chat', 'ask'].includes(selected) && predict}{tabs}</div>}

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
  if (status === 'error' && saved) return <p className="offline">You are offline. Ball by ball needs the internet. The scorecard and the race are saved on this device.</p>;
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
