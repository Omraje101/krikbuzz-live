import { playMatch } from './engine.js';

const KEEP_LOOPS = 3; // about 30 minutes of history; stops a free database from filling up

/**
 * Drives one match. With repeat it starts again when it ends (demo); without, it stops at the end until run() is called again (friendly).
 * Every tick: work out the next ball, SAVE it, then publish it.
 * Saving first means a fan can never see a ball that replay cannot find.
 */
export class Simulator {
  constructor({ matchId, seed, store, publish, intervalMs = 2500, repeat = true }) {
    Object.assign(this, { matchId, store, publish, intervalMs, repeat });
    this.script = playMatch(seed).balls; // the same match on every loop
    this.last = null;    // the last ball that was saved
    this.current = null; // the ball being saved right now, or the last one
    this.timer = null;
    this.stopped = false;
    this.running = false;
  }

  /** Find out where the match was, so it can carry on after a restart. */
  async load() {
    this.last = await this.store.lastBall(this.matchId);
    this.current = this.last;
  }

  /** Not async, so two "start" requests at the same moment can't start it twice. */
  run() {
    if (this.running) return;
    this.running = true;
    this.schedule(Date.now() + this.intervalMs);
  }

  async start() {
    await this.load();
    this.run();
  }

  get status() {
    if (this.running) return 'live';
    return this.last ? 'finished' : 'upcoming';
  }

  /** The loop of the next ball. Goes up as soon as a match ends. */
  get loop() { return this.nextBall().loop; }

  /** Can fans still predict this over of the current loop? */
  isOpen(innings, over) {
    const now = this.current;
    if (now?.loop !== this.loop) return true; // no ball of this loop has been bowled
    return innings > now.innings || (innings === now.innings && over > now.over);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  // Aim at fixed times, so slow database writes don't make the gap longer and longer.
  schedule(at) {
    if (this.stopped || !this.running) return;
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
    this.current = ball; // closes predictions for this over BEFORE anyone can see the ball
    if (await this.store.insertBall(ball)) {
      this.advance(ball);
      if (ball.index === 0) await this.store.deleteLoopsBefore(this.matchId, ball.loop - KEEP_LOOPS + 1);
      return;
    }
    // Another server saved this seq first (normal for a moment during a deploy).
    // Pass on what it saved instead of bowling a different ball.
    for (const missed of await this.store.ballsSince(this.matchId, ball.seq - 1)) {
      this.advance(missed);
    }
  }

  advance(ball) {
    this.last = ball;
    this.current = ball;
    if (ball.result && !this.repeat) this.running = false; // only the last ball of a match has a result
    this.publish(ball);
  }
}
