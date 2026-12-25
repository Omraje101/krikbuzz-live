// Cricket rules as pure code: no database, no clock, no network.
// Same input always gives the same output, which makes it easy to test.
import { TEAMS } from './teams.js';

export const OVERS = 20;

const other = (t) => (t === 'PUN' ? 'CHE' : 'PUN');
export const oversText = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const runRate = (runs, legal) => (legal ? Number(((runs * 6) / legal).toFixed(2)) : 0);

export function newInnings(number, batting, target = null) {
  const players = TEAMS[batting].players;
  const s = {
    number, batting, bowling: other(batting), target,
    runs: 0, wickets: 0, legalBalls: 0, extras: 0,
    batters: {}, bowlers: {},
    striker: players[0], nonStriker: players[1], nextIn: 2, done: false,
  };
  s.batters[s.striker] = freshBatter();
  s.batters[s.nonStriker] = freshBatter();
  return s;
}
const freshBatter = () => ({ runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
const freshBowler = () => ({ legalBalls: 0, runs: 0, wickets: 0 });

// Five bowlers take turns, so nobody bowls two overs in a row or more than four.
export const bowlerFor = (s) => TEAMS[s.bowling].players[6 + (Math.floor(s.legalBalls / 6) % 5)];

/**
 * Apply one delivery to an innings. CHANGES `s` and returns the facts of the ball.
 * delivery: { bat, extra, extraType, wicket }
 *   bat       runs off the bat
 *   extra     extra runs, including the 1-run penalty for a wide or no-ball
 *   extraType null | 'wide' | 'noball' | 'bye' | 'legbye'
 *   wicket    null | 'bowled' | 'caught' | 'lbw' | 'run out'
 */
export function applyDelivery(s, { bat = 0, extra = 0, extraType = null, wicket = null }) {
  if (s.done) throw new Error('innings is over');
  const penalty = extraType === 'wide' || extraType === 'noball';
  const legal = !penalty; // wides and no-balls are bowled again
  const over = Math.floor(s.legalBalls / 6) + 1;
  const ball = (s.legalBalls % 6) + 1;
  const striker = s.striker;
  const bowler = bowlerFor(s);
  const batter = s.batters[striker];
  const figures = (s.bowlers[bowler] ??= freshBowler());
  const total = bat + extra;

  s.runs += total;
  s.extras += extra;
  batter.runs += bat;
  if (bat === 4) batter.fours++;
  if (bat === 6) batter.sixes++;
  if (extraType !== 'wide') batter.balls++;       // a wide is not a ball faced
  figures.runs += bat + (penalty ? extra : 0);    // byes and leg-byes don't count against the bowler
  if (legal) { s.legalBalls++; figures.legalBalls++; }

  if (wicket) {
    s.wickets++;
    batter.out = wicket;
    if (wicket !== 'run out') figures.wickets++;  // a run-out is not the bowler's wicket
    if (s.wickets < 10) {
      s.striker = TEAMS[s.batting].players[s.nextIn++];
      s.batters[s.striker] = freshBatter();
    }
  }

  // Batters swap ends when they RUN an odd number. The penalty run is not run.
  const ran = total - (penalty ? 1 : 0);
  if (ran % 2 === 1) swapEnds(s);
  if (legal && s.legalBalls % 6 === 0) swapEnds(s); // end of over

  const chased = s.target !== null && s.runs >= s.target;
  s.done = s.wickets === 10 || s.legalBalls === OVERS * 6 || chased;

  return {
    innings: s.number, over, ball, label: `${over - 1}.${ball}`,
    striker, bowler,
    runs: { bat, extra, total }, extraType, legal,
    wicket: wicket ? { how: wicket, player: striker } : null,
    overEnd: legal && s.legalBalls % 6 === 0,
    inningsEnd: s.done,
    score: scoreOf(s),
  };
}
const swapEnds = (s) => { [s.striker, s.nonStriker] = [s.nonStriker, s.striker]; };

// The scoreboard after a ball. It travels with every ball, so clients never do arithmetic.
export function scoreOf(s) {
  const line = (name) => ({ name, runs: s.batters[name].runs, balls: s.batters[name].balls });
  return {
    innings: s.number, batting: s.batting, bowling: s.bowling,
    runs: s.runs, wickets: s.wickets, overs: oversText(s.legalBalls),
    runRate: runRate(s.runs, s.legalBalls), target: s.target,
    ballsLeft: OVERS * 6 - s.legalBalls,
    batters: s.wickets === 10 ? [] : [line(s.striker), line(s.nonStriker)],
  };
}

export function resultOf(first, second) {
  if (second.runs >= second.target) {
    const n = 10 - second.wickets;
    return `${TEAMS[second.batting].name} won by ${n} wicket${n === 1 ? '' : 's'}`;
  }
  const margin = second.target - 1 - second.runs;
  if (margin === 0) return 'Match tied';
  return `${TEAMS[first.batting].name} won by ${margin} run${margin === 1 ? '' : 's'}`;
}

// Small seeded random generator (mulberry32): the same seed gives the same match.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [weight, delivery] - weights add up to 100.
const OUTCOMES = [
  [33, { bat: 0 }], [35, { bat: 1 }], [7, { bat: 2 }], [1, { bat: 3 }], [10, { bat: 4 }], [4, { bat: 6 }],
  [3, { extra: 1, extraType: 'wide' }], [0.5, { extra: 5, extraType: 'wide' }],
  [0.5, { extra: 1, extraType: 'noball' }], [0.5, { bat: 4, extra: 1, extraType: 'noball' }],
  [0.5, { extra: 1, extraType: 'bye' }], [1, { extra: 1, extraType: 'legbye' }],
  [2.2, { wicket: 'caught' }], [0.8, { wicket: 'bowled' }], [0.6, { wicket: 'lbw' }], [0.4, { wicket: 'run out' }],
];
export function pickDelivery(random) {
  let r = random() * 100;
  for (const [weight, delivery] of OUTCOMES) if ((r -= weight) < 0) return delivery;
  return { bat: 0 };
}

/** Play a whole match from a seed. Returns every ball plus both final innings. */
export function playMatch(seed) {
  const random = seeded(seed);
  const balls = [];
  const innings = [newInnings(1, 'PUN')];
  while (!innings[0].done) balls.push(applyDelivery(innings[0], pickDelivery(random)));
  innings.push(newInnings(2, 'CHE', innings[0].runs + 1));
  while (!innings[1].done) balls.push(applyDelivery(innings[1], pickDelivery(random)));
  balls.at(-1).result = resultOf(...innings);
  return { balls, innings };
}
