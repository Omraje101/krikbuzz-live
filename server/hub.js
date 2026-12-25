import { WebSocketServer, WebSocket } from 'ws';

const MAX_BUFFER = 1_000_000; // bytes waiting for one slow fan before we drop them

/** Sends every ball to every connected fan of a match, and replays missed balls first. */
export class Hub {
  constructor({ store, hasMatch }) {
    this.store = store;
    this.hasMatch = hasMatch;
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

    // The fan joined the room BEFORE we read the database, so a ball bowled during the
    // read lands in fan.waiting. Nothing can fall between "missed" and "live".
    try {
      const missed = await this.store.ballsSince(matchId, since);
      for (const ball of missed) this.send(fan, ball, JSON.stringify(ball));
      for (const [ball, text] of fan.waiting) this.send(fan, ball, text);
      fan.waiting = null;
    } catch (err) {
      console.error('replay failed:', err.message);
      ws.close(1011, 'replay failed'); // the client reconnects with the same since
    }
  }

  publish(ball) {
    const text = JSON.stringify(ball); // once, not once per fan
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
