import { useEffect, useMemo, useRef, useState } from 'react';
import { get } from './api.js';
import { addToCard } from '../../server/scorecard.js';
import { connectToMatch } from './connection.js';
import { saveCard, savedCard } from './device.js';
import { addBall, addCommentary, announcement, mergeMessages } from './match.js';
import { addToMatch, beforeMatch, missedOf, raceOf } from './story.js';

/** Connects to a match and gives the page everything it needs to draw. */
export function useMatch(matchId) {
  const [status, setStatus] = useState('loading'); // loading | live | reconnecting | error
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);          // newest first
  const [spoken, setSpoken] = useState('');        // text for screen readers
  // The scorecard as { card, savedAt }. Starts with the one saved on this device, if any.
  const [saved, setSaved] = useState(() => savedCard(matchId));
  const [whole, setWhole] = useState(null);        // every ball of this match, oldest first, or null until we have them all
  const [wholeError, setWholeError] = useState(false);
  const [liveBall, setLiveBall] = useState(null);  // the last ball that came live, not in a replay: only these are played in the stadium
  const [missed, setMissed] = useState(null);      // what happened while we were away, see missedOf in story.js
  const [cardError, setCardError] = useState('');
  const [board, setBoard] = useState(null);        // leaderboard rows, or null while loading
  const [boardError, setBoardError] = useState('');
  const [messages, setMessages] = useState(null);  // chat, oldest first, or null while loading
  const [chatError, setChatError] = useState('');
  const liveBalls = useRef([]);     // balls that came since the last (re)connect, oldest first
  const liveChat = useRef([]);      // messages that came since the last (re)connect
  const removed = useRef(new Set()); // ids of messages that were blocked late
  const connection = useRef(null);
  const wholeNow = useRef(null);    // the same as the state, but can be read at once when a ball comes
  const wholeWait = useRef(0);      // no new request before this time
  const replay = useRef({ on: false, balls: [], timer: 0 }); // the balls that come back after a reconnect

  // Balls that arrived while the card was loading are added to it.
  async function loadCard() {
    try {
      const { scorecard } = await get(`/api/matches/${matchId}/scorecard`);
      setSaved({ card: liveBalls.current.filter((b) => b.seq > scorecard.seq).reduce(addToCard, scorecard), savedAt: Date.now() });
      setCardError('');
    } catch (err) {
      setCardError(err.message);
    }
  }

  // The overs, the race and the big moments need every ball of the match. A gap means that we don't have them all: a new
  // visit, or a very long break. Then the match is asked for once, and every ball after that is added without a request.
  function keepWhole(balls) {
    wholeNow.current = balls;
    setWhole(balls);
  }
  function addToWhole(ball) {
    keepWhole(addToMatch(wholeNow.current, ball));
    if (wholeNow.current?.at(-1).seq >= ball.seq || Date.now() < wholeWait.current) return;
    wholeWait.current = Date.now() + 15_000;
    get(`/api/matches/${matchId}/balls?since=${beforeMatch(ball)}`).then(({ balls: all }) => {
      keepWhole([...all, ...liveBalls.current.filter((b) => b.seq > all.at(-1).seq)].reduce(addToMatch, null));
      setWholeError(false);
    }).catch(() => setWholeError(true));
  }

  // Missed balls come in one burst. When it has been quiet for a moment, say what happened.
  function countMissed(ball) {
    const { current } = replay;
    if (!current.on) return;
    current.balls.push(ball);
    clearTimeout(current.timer);
    current.timer = setTimeout(() => {
      setMissed(missedOf(current.balls));
      replay.current = { on: false, balls: [], timer: 0 };
    }, 700);
  }

  async function loadBoard() {
    try {
      setBoard((await get(`/api/matches/${matchId}/leaderboard`)).leaderboard);
      setBoardError('');
    } catch (err) {
      setBoardError(err.message);
    }
  }

  const keep = (list) => list.filter((m) => !removed.current.has(m.id));
  function addMessage(message) {
    liveChat.current.push(message);
    setMessages((old) => keep(mergeMessages(old, [message])));
  }
  function removeMessage(id) {
    removed.current.add(id);
    setMessages((old) => old && keep(old));
  }

  // The history replaces what we had, because something may have been removed while we were away.
  // Messages that arrived live while it was loading are added to it.
  async function loadChat() {
    try {
      const history = (await get(`/api/matches/${matchId}/chat`)).messages;
      setMessages(keep(mergeMessages(history, liveChat.current)));
      setChatError('');
    } catch (err) {
      setChatError(err.message);
    }
  }

  // The race is kept with the card, so the chart also works offline. It is small: three numbers for each ball.
  const race = useMemo(() => (whole ? raceOf(whole) : saved?.race ?? null), [whole]);
  useEffect(() => { if (saved) saveCard(matchId, { ...saved, race }); }, [matchId, saved, race]);

  useEffect(() => {
    const c = connectToMatch({
      base: window.location.origin,
      matchId,
      onMatch: setMatch,
      onStatus: (next) => {
        setStatus(next);
        if (next === 'reconnecting') { clearTimeout(replay.current.timer); replay.current.on = true; } // a second drop adds to the same count
        if (next === 'live') { liveBalls.current = []; liveChat.current = []; loadCard(); loadBoard(); loadChat(); } // first load, and again after a reconnect: these are not replayed
      },
      onLeaderboard: setBoard,
      onChat: addMessage,
      onChatRemoved: removeMessage,
      onCommentary: (line) => {
        setBalls((old) => addCommentary(old, line));
        if (wholeNow.current) keepWhole(addCommentary(wholeNow.current, line));
      },
      onReset: () => { setBalls([]); keepWhole(null); replay.current = { on: false, balls: [], timer: 0 }; }, // these are not missed balls
      onBall: (ball, { replayed }) => {
        setBalls((old) => addBall(old, ball));
        liveBalls.current = [...liveBalls.current.slice(-50), ball]; // 50 balls is two minutes, enough for any slow answer
        addToWhole(ball);
        if (replayed) countMissed(ball); else setLiveBall(ball);
        setSaved((old) => {
          const card = old && addToCard(old.card, ball);
          return !old || card === old.card ? old : { card, savedAt: Date.now() };
        });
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
      clearTimeout(replay.current.timer);
      c.stop();
    };
  }, [matchId]);

  return {
    status, match, balls, whole, wholeError, race, liveBall, missed, clearMissed: () => setMissed(null), spoken, saved, cardError, loadCard, board, boardError, loadBoard, messages, chatError, loadChat, addMessage,
    retryNow: () => connection.current.retryNow(),
  };
}
