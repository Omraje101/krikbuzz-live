// Fans guess the runs of an over that has not started. Points come after the over.
import express from 'express';
import { OVERS } from './engine.js';

const BUCKETS = ['0-5', '6-10', '11+']; // in order, so "beside" means one step apart

const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export function pointsFor(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketOf(runs)));
  return [10, 3, 0][distance];
}

/**
 * What happened to an over. balls: the over's stored balls, plus the ball that ended the innings if it has ended.
 * waiting = not finished yet, void = the innings ended before this over began.
 */
export function overResult(balls, over) {
  const mine = balls.filter((b) => b.over === over);
  if (mine.some((b) => b.overEnd || b.inningsEnd)) {
    return { status: 'scored', runs: mine.reduce((sum, b) => sum + b.runs.total, 0) }; // total includes extras
  }
  if (mine.length === 0 && balls.some((b) => b.inningsEnd)) return { status: 'void', runs: null };
  return { status: 'waiting' };
}

/** The loop fans can predict now. As soon as a match ends, that is the next one. ball: the latest ball, or null. */
export const loopAfter = (ball) => (ball ? ball.loop + (ball.result ? 1 : 0) : 1);

/** Can fans still predict this over, if "ball" is the latest one? */
export function isOpen(ball, innings, over) {
  if (!ball || ball.result) return true; // no ball of this loop has been bowled
  return innings > ball.innings || (innings === ball.innings && over > ball.over);
}

/** Adds the rank. Equal points share a rank: 1, 2, 2, 4. */
export function ranked(rows) {
  return rows.map((row) => ({ rank: 1 + rows.filter((r) => r.points > row.points).length, ...row }));
}

// Lists what the fan may see of their own prediction.
const publicPrediction = ({ loop, innings, over, bucket, status, runs, points }) => ({ loop, innings, over, bucket, status, runs, points });

export function createPredictions({ store, matches, hub, requireAuth }) {
  const leaderboard = async (matchId) => ranked(await store.pointTotals(matchId));

  /**
   * Scores every waiting prediction whose over is finished, including ones missed by a crash.
   * Safe to run twice: the store only changes predictions still marked "waiting", and totals are
   * summed from the predictions each time, so nothing is ever added twice.
   */
  async function score(matchId) {
    try {
      let changed = false;
      for (const { loop, innings, over } of await store.waitingOvers(matchId)) {
        let { status, runs } = overResult(await store.ballsForScoring(matchId, loop, innings, over), over);
        // An old loop with no balls left can never be scored.
        if (status === 'waiting' && loop < loopAfter(matches.get(matchId).simulator.last)) { status = 'void'; runs = null; }
        if (status === 'waiting') continue;
        for (const bucket of BUCKETS) {
          const points = status === 'scored' ? pointsFor(bucket, runs) : 0;
          await store.settlePredictions({ matchId, loop, innings, over, bucket }, { status, runs, points });
        }
        changed = true;
      }
      if (changed) hub.broadcast(matchId, { type: 'leaderboard', matchId, leaderboard: await leaderboard(matchId) });
    } catch (err) {
      console.error('scoring failed, will be tried again after the next over:', err.message);
    }
  }

  const router = express.Router();
  const findMatch = (req, res, next) => {
    if (!matches.has(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    next();
  };

  router.post('/:id/predictions', requireAuth, findMatch, async (req, res) => {
    const { innings, over, bucket } = req.body ?? {};
    if (innings !== 1 && innings !== 2) return res.status(400).json({ error: 'innings must be 1 or 2' });
    if (!Number.isInteger(over) || over < 1 || over > OVERS) return res.status(400).json({ error: `over must be a whole number from 1 to ${OVERS}` });
    if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });

    // Two views of "now". Memory knows about a ball that is still being saved. The database knows about a ball
    // that another server bowled, which happens for a moment during a deploy. Trust whichever is further ahead.
    const saved = await store.lastBall(req.params.id);
    const { current } = matches.get(req.params.id).simulator; // read after the wait, so it is up to date
    const latest = (saved?.seq ?? 0) > (current?.seq ?? 0) ? saved : current;
    if (!isOpen(latest, innings, over)) return res.status(409).json({ error: 'This over has already started' });
    const prediction = {
      matchId: req.params.id, loop: loopAfter(latest), innings, over, userId: req.user.id, bucket,
      name: req.user.name, // copied here so the leaderboard needs only one collection
      status: 'waiting', runs: null, points: 0, createdAt: Date.now(),
    };
    // No "did they already predict?" question first: the unique index answers it, even for requests at the same moment.
    if (!(await store.createPrediction(prediction))) return res.status(409).json({ error: 'You already predicted this over' });
    res.status(201).json({ prediction: publicPrediction(prediction) });
  });

  router.get('/:id/predictions/me', requireAuth, findMatch, async (req, res) => {
    const [mine, totals] = await Promise.all([
      store.recentPredictions(req.params.id, req.user.id, 10),
      store.pointTotals(req.params.id, req.user.id),
    ]);
    res.json({ points: totals[0]?.points ?? 0, predictions: mine.map(publicPrediction) });
  });

  router.get('/:id/leaderboard', findMatch, async (req, res) => {
    res.json({ leaderboard: await leaderboard(req.params.id) });
  });

  return { router, score };
}
