import { useEffect, useRef, useState } from 'react';
import { get } from './api.js';
import { connectToMatch } from './connection.js';
import { addBall, addCommentary, announcement, mergeMessages } from './match.js';

/** Connects to a match and gives the page everything it needs to draw. */
export function useMatch(matchId) {
  const [status, setStatus] = useState('loading'); // loading | live | reconnecting | error
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);          // newest first
  const [spoken, setSpoken] = useState('');        // text for screen readers
  const [board, setBoard] = useState(null);        // leaderboard rows, or null while loading
  const [boardError, setBoardError] = useState('');
  const [messages, setMessages] = useState(null);  // chat, oldest first, or null while loading
  const [chatError, setChatError] = useState('');
  const liveChat = useRef([]);      // messages that came since the last (re)connect
  const removed = useRef(new Set()); // ids of messages that were blocked late
  const connection = useRef(null);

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

  useEffect(() => {
    const c = connectToMatch({
      base: window.location.origin,
      matchId,
      onMatch: setMatch,
      onStatus: (next) => {
        setStatus(next);
        if (next === 'live') { liveChat.current = []; loadBoard(); loadChat(); } // first load, and again after a reconnect: these are not replayed
      },
      onLeaderboard: setBoard,
      onChat: addMessage,
      onChatRemoved: removeMessage,
      onCommentary: (line) => setBalls((old) => addCommentary(old, line)),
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

  return {
    status, match, balls, spoken, board, boardError, loadBoard, messages, chatError, loadChat, addMessage,
    retryNow: () => connection.current.retryNow(),
  };
}
