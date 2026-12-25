import { playMatch } from './engine.js';

const KEEP_LOOPS = 3; // about 30 minutes of history; stops a free database from filling up

/**
 * Drives one match. With repeat it starts the next one when it ends (demo); without, it stops at the end until run() is called again (friendly).
 * Every tick: work out the next ball, SAVE it, then publish it.
 * Saving first means a fan can never see a ball that replay cannot find.
 */
export class Simulator {
  constructor({ matchId, seeds, store, publish, intervalMs = 2500, repeat = true, onTiming = () => {}, wordsFor = () => null }) {
    Object.assign(this, { matchId, seeds, store, publish, intervalMs, repeat, onTiming, wordsFor });
    this.scripts = new Map(); // seed -> every ball of that match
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

  /** The same seed always gives the same balls, so each match is worked out once and kept. */
  script(seed) {
    if (!this.scripts.has(seed)) this.scripts.set(seed, playMatch(seed).balls);
    return this.scripts.get(seed);
  }

  nextBall() {
    let loop = 1, index = 0, seed = this.seeds[0];
    if (this.last) {
      // Finish the match we are in. Its seed is on every ball; balls saved before that was added used the first seed.
      loop = this.last.loop;
      index = this.last.index + 1;
      seed = this.last.seed ?? this.seeds[0];
      if (index >= this.script(seed).length) {
        loop++;
        index = 0;
        seed = this.seeds[(loop - 1) % this.seeds.length]; // loop 1 uses the first seed, loop 2 the second...
      }
    }
    return {
      type: 'ball', matchId: this.matchId, seq: (this.last?.seq ?? 0) + 1,
      loop, seed, index, ...this.script(seed)[index], ts: Date.now(),
      ...this.wordsFor({ seed, index }), // commentary and summary: a look in memory, nothing to wait for. No line yet: nothing is added
    };
  }

  async tick() {
    const ball = this.nextBall();
    this.current = ball; // closes predictions for this over BEFORE anyone can see the ball
    const start = performance.now();
    if (await this.store.insertBall(ball)) {
      const saved = performance.now();
      this.advance(ball);
      this.onTiming({ seq: ball.seq, index: ball.index, saveMs: Math.round(saved - start), publishMs: Math.round(performance.now() - saved) });
      if (ball.index === 0) this.deleteOldLoops(ball.loop); // not awaited: the next ball must not wait for it
      return;
    }
    // Another server saved this seq first (normal for a moment during a deploy).
    // Pass on what it saved instead of bowling a different ball.
    for (const missed of await this.store.ballsSince(this.matchId, ball.seq - 1)) {
      this.advance(missed);
    }
  }

  async deleteOldLoops(loop) {
    try {
      await this.store.deleteLoopsBefore(this.matchId, loop - KEEP_LOOPS + 1);
    } catch (err) {
      console.error('deleting old balls failed, will be tried again after the next match:', err.message);
    }
  }

  advance(ball) {
    this.last = ball;
    this.current = ball;
    if (ball.result && !this.repeat) this.running = false; // only the last ball of a match has a result
    this.publish(ball);
  }
}
