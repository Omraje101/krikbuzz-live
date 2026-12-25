// Keeps one fan connected to a match. No React in here, so it can be tested with plain Node.

const FIRST_LOAD_BALLS = 30; // how much history a new fan sees
const SILENCE_MS = 12_000;   // a ball comes every 2.5 s, so 12 s of silence means a dead connection

// Wait about 1, 2, 4, 8, then 15 seconds. The random half (jitter) stops thousands of
// fans from all coming back in the same instant after a server restart.
export function retryDelay(attempt, random = Math.random) {
  const longest = Math.min(15_000, 1000 * 2 ** attempt);
  return longest / 2 + random() * (longest / 2);
}

export function connectToMatch({ base, matchId, onMatch, onBall, onLeaderboard, onChat, onChatRemoved, onCommentary, onStatus, onReset }) {
  let lastSeq = null;  // the last ball we showed; null means we have none yet
  let attempt = 0;     // failed tries in a row
  let wasLive = false;
  let ws = null;
  let retryTimer, silenceTimer;
  let openId = 0;      // goes up on every drop, so an old, slow fetch knows it is out of date

  // The same path is used for the first load and for every reconnect.
  async function open() {
    drop();
    const id = openId;
    try {
      const res = await fetch(`${base}/api/matches`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`matches: ${res.status}`);
      const match = (await res.json()).matches.find((m) => m.id === matchId);
      if (!match) throw new Error('match not found');
      if (id !== openId) return;

      // The server is behind us: its data was wiped (in-memory mode restarted). Start again.
      if (lastSeq !== null && match.lastSeq < lastSeq) { lastSeq = null; onReset(); }
      onMatch(match);

      const since = lastSeq ?? Math.max(0, match.lastSeq - FIRST_LOAD_BALLS);
      ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=${matchId}&since=${since}`);
      if (match.status === 'live') expectABall(); // silence is normal before a match starts and after it ends
      ws.onopen = () => { wasLive = true; onStatus('live'); };
      ws.onclose = retry; // a failed connection also ends in "close"
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type === 'leaderboard') return onLeaderboard(message.leaderboard);
        if (message.type === 'chat') return onChat(message);
        if (message.type === 'chat-removed') return onChatRemoved(message.id);
        if (message.type === 'commentary') return onCommentary(message);
        if (message.type !== 'ball') return;
        const ball = message;
        if (ball.result) clearTimeout(silenceTimer); // the match may be over
        else expectABall();
        if (lastSeq !== null && ball.seq <= lastSeq) return; // duplicate
        lastSeq = ball.seq;
        attempt = 0; // reset on a real ball, not on open: a server that opens and closes stays backed off
        onBall(ball, { replayed: ball.seq <= match.lastSeq });
      };
    } catch {
      if (id === openId) retry();
    }
  }

  function retry() {
    drop();
    onStatus(wasLive ? 'reconnecting' : 'error');
    retryTimer = setTimeout(open, retryDelay(attempt++));
  }

  // A phone that loses signal often gets no "close" event, so we also watch for silence.
  function expectABall() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(retry, SILENCE_MS);
  }

  function drop() {
    openId++;
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    ws = null;
  }

  function retryNow() { attempt = 0; open(); }

  open();
  return { retry, retryNow, stop: drop };
}
