import { playMatch } from './engine.js';

const KEEP_LOOPS = 3; // about 30 minutes of history; stops a free database from filling up

/**
 * Drives one always-live match. Every tick: work out the next ball, SAVE it, then publish it.
 * Saving first means a fan can never see a ball that replay cannot find.
 */
export class Simulator {
  constructor({ matchId, seed, store, publish, intervalMs = 2500 }) {
    Object.assign(this, { matchId, store, publish, intervalMs });
    this.script = playMatch(seed).balls; // the same match on every loop
    this.last = null;
    this.timer = null;
    this.stopped = false;
  }

  async start() {
    this.last = await this.store.lastBall(this.matchId); // carry on after a restart
    this.schedule(Date.now() + this.intervalMs);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  // Aim at fixed times, so slow database writes don't make the gap longer and longer.
  schedule(at) {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      try {
        await this.tick();
      } catch (err) {
        console.error('tick failed, same ball will be retried:', err.message);
      }
      this.schedule(Math.max(at + this.intervalMs, Date.now()));
    }, Math.max(0, at - Date.now()));
  }

  nextBall() {
    let loop = this.last?.loop ?? 1;
    let index = (this.last?.index ?? -1) + 1;
    if (index >= this.script.length) { loop++; index = 0; }
    return {
      type: 'ball', matchId: this.matchId, seq: (this.last?.seq ?? 0) + 1,
      loop, index, ...this.script[index], ts: Date.now(),
    };
  }

  async tick() {
    const ball = this.nextBall();
    if (await this.store.insertBall(ball)) {
      this.last = ball;
      this.publish(ball);
      if (ball.index === 0) await this.store.deleteLoopsBefore(this.matchId, ball.loop - KEEP_LOOPS + 1);
      return;
    }
    // Another server saved this seq first (normal for a moment during a deploy).
    // Pass on what it saved instead of bowling a different ball.
    for (const missed of await this.store.ballsSince(this.matchId, ball.seq - 1)) {
      this.last = missed;
      this.publish(missed);
    }
  }
}
