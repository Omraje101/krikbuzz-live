import { WebSocketServer, WebSocket } from 'ws';

const MAX_BUFFER = 1_000_000; // bytes waiting for one slow fan before we drop them
const REMEMBER = 800;         // balls kept in memory per match: a bit more than the 3 loops kept in the database

/** Sends every ball to every connected fan of a match, and replays missed balls first. */
export class Hub {
  constructor({ store, hasMatch, remember = REMEMBER }) {
    this.store = store;
    this.hasMatch = hasMatch;
    this.remember = remember;
    this.recent = new Map(); // matchId -> [[ball, text]], oldest first, without gaps
    this.loaded = new Set(); // matches whose older balls are in memory
    this.rooms = new Map(); // matchId -> Set of fans
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
    // Ping everyone; drop connections that did not answer the previous ping.
    this.heartbeat = setInterval(() => {
      for (const ws of this.wss.clients) {
        if (!ws.alive) { ws.terminate(); continue; }
        ws.alive = false;
        ws.ping();
      }
    }, 25_000);
  }

  attach(server) {
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => {}); // a fan who disconnects at this moment must not crash the server
      const reject = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      let url;
      try { url = new URL(req.url, 'http://localhost'); } catch { return reject('400 Bad Request'); }
      if (url.pathname !== '/ws') return reject('404 Not Found');
      const matchId = url.searchParams.get('matchId');
      if (!this.hasMatch(matchId)) return reject('404 Not Found');
      const raw = url.searchParams.get('since');
      const since = raw === null || raw === '' ? null : Number(raw);
      if (since !== null && (!Number.isSafeInteger(since) || since < 0)) return reject('400 Bad Request');
      this.wss.handleUpgrade(req, socket, head, (ws) => this.join(ws, matchId, since));
    });
  }

  /** Fill the memory once, soon after startup. Until then, replays come from the database. */
  async load(matchId, lastSeq) {
    const balls = await this.store.ballsSince(matchId, Math.max(0, lastSeq - this.remember));
    // Balls may have been bowled while we were reading. Keep those, and put only the older ones in front.
    const live = this.recent.get(matchId) ?? [];
    const firstLive = live[0]?.[0].seq ?? Infinity;
    const older = balls.filter((ball) => ball.seq < firstLive).map((ball) => [ball, JSON.stringify(ball)]);
    this.recent.set(matchId, [...older, ...live]);
    this.loaded.add(matchId);
  }

  /**
   * Every ball after "since" as [ball, text], or null if memory does not reach back that far.
   * Fifty fans connecting at once used to mean fifty database queries, which froze our small server.
   */
  missedFromMemory(matchId, since) {
    const recent = this.recent.get(matchId) ?? [];
    const first = recent[0]?.[0].seq;
    if (first === undefined || since < first - 1) return null;
    return recent.slice(Math.max(0, since - first + 1)); // seq has no gaps, so we can jump to the place
  }

  /** Every ball in memory, oldest first, or null before load() is done. */
  ballsInMemory(matchId) {
    return this.loaded.has(matchId) ? this.recent.get(matchId).map(([ball]) => ball) : null;
  }

  /** The newest ball in memory that passes the test. */
  lastBallWhere(matchId, test) {
    return this.recent.get(matchId)?.findLast(([ball]) => test(ball))?.[0];
  }

  /** Puts a late line into the ball, so replays have it, and tells the fans if the ball can still be on their screen. */
  addCommentary(matchId, seq, line, tellFans) {
    const entry = this.recent.get(matchId)?.find(([ball]) => ball.seq === seq);
    if (entry) {
      entry[0] = { ...entry[0], ...line };
      entry[1] = JSON.stringify(entry[0]);
    }
    if (tellFans) this.broadcast(matchId, { type: 'commentary', matchId, seq, ...line });
  }

  async join(ws, matchId, since) {
    const fan = { ws, lastSeq: since ?? 0, waiting: since === null ? null : [] };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    if (!this.rooms.has(matchId)) this.rooms.set(matchId, new Set());
    const room = this.rooms.get(matchId);
    room.add(fan);
    ws.on('close', () => room.delete(fan));

    if (since === null) return; // new fan, live balls only

    // The usual case. No waiting in here, so no ball can be bowled between "missed" and "live".
    const missed = this.missedFromMemory(matchId, since);
    if (missed) {
      fan.waiting = null;
      for (const [ball, text] of missed) this.send(fan, ball, text);
      return;
    }

    // Older than memory: ask the database.
    // The fan joined the room BEFORE we read the database, so a ball bowled during the
    // read lands in fan.waiting. Nothing can fall between "missed" and "live".
    try {
      const older = await this.store.ballsSince(matchId, since);
      for (const ball of older) this.send(fan, ball, JSON.stringify(ball));
      for (const [ball, text] of fan.waiting) this.send(fan, ball, text);
      fan.waiting = null;
    } catch (err) {
      console.error('replay failed:', err.message);
      ws.close(1011, 'replay failed'); // the client reconnects with the same since
    }
  }

  publish(ball) {
    const text = JSON.stringify(ball); // once, not once per fan
    const recent = this.recent.get(ball.matchId) ?? [];
    this.recent.set(ball.matchId, recent);
    // During a deploy, load() may already have read this ball from the other server.
    if (ball.seq > (recent.at(-1)?.[0].seq ?? 0)) recent.push([ball, text]);
    if (recent.length > this.remember) recent.shift();
    for (const fan of this.rooms.get(ball.matchId) ?? []) {
      if (fan.waiting) fan.waiting.push([ball, text]);
      else this.send(fan, ball, text);
    }
  }

  /** For messages that are not balls. They have no seq and are not replayed. */
  broadcast(matchId, message) {
    const text = JSON.stringify(message);
    for (const { ws } of this.rooms.get(matchId) ?? []) {
      if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_BUFFER) ws.send(text);
    }
  }

  send(fan, ball, text) {
    if (ball.seq <= fan.lastSeq) return; // already sent during replay
    if (fan.ws.readyState !== WebSocket.OPEN) return;
    if (fan.ws.bufferedAmount > MAX_BUFFER) return fan.ws.terminate(); // they reconnect and replay
    fan.lastSeq = ball.seq;
    fan.ws.send(text);
  }

  close() {
    clearInterval(this.heartbeat);
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }
}
