import { useEffect, useRef, useState } from 'react';
import { get } from './api.js';
import { addToCard } from '../../server/scorecard.js';
import { connectToMatch } from './connection.js';
import { saveCard, savedCard } from './device.js';
import { addBall, addCommentary, announcement, mergeMessages } from './match.js';

/** Connects to a match and gives the page everything it needs to draw. */
export function useMatch(matchId) {
  const [status, setStatus] = useState('loading'); // loading | live | reconnecting | error
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);          // newest first
  const [spoken, setSpoken] = useState('');        // text for screen readers
  // The scorecard as { card, savedAt }. Starts with the one saved on this device, if any.
  const [saved, setSaved] = useState(() => savedCard(matchId));
  const [cardError, setCardError] = useState('');
  const [board, setBoard] = useState(null);        // leaderboard rows, or null while loading
  const [boardError, setBoardError] = useState('');
  const [messages, setMessages] = useState(null);  // chat, oldest first, or null while loading
  const [chatError, setChatError] = useState('');
  const liveBalls = useRef([]);     // balls that came since the last (re)connect, oldest first
  const liveChat = useRef([]);      // messages that came since the last (re)connect
  const removed = useRef(new Set()); // ids of messages that were blocked late
  const connection = useRef(null);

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

  useEffect(() => { if (saved) saveCard(matchId, saved); }, [matchId, saved]);

  useEffect(() => {
    const c = connectToMatch({
      base: window.location.origin,
      matchId,
      onMatch: setMatch,
      onStatus: (next) => {
        setStatus(next);
        if (next === 'live') { liveBalls.current = []; liveChat.current = []; loadCard(); loadBoard(); loadChat(); } // first load, and again after a reconnect: these are not replayed
      },
      onLeaderboard: setBoard,
      onChat: addMessage,
      onChatRemoved: removeMessage,
      onCommentary: (line) => setBalls((old) => addCommentary(old, line)),
      onReset: () => setBalls([]),
      onBall: (ball, { replayed }) => {
        setBalls((old) => addBall(old, ball));
        liveBalls.current = [...liveBalls.current.slice(-50), ball]; // 50 balls is two minutes, enough for any slow answer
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
      c.stop();
    };
  }, [matchId]);

  return {
    status, match, balls, spoken, saved, cardError, loadCard, board, boardError, loadBoard, messages, chatError, loadChat, addMessage,
    retryNow: () => connection.current.retryNow(),
  };
}
