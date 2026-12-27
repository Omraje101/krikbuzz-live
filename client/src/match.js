// Turns ball data into words and small lists. Pure functions: no React, no network.

const FEED_LIMIT = 150; // a bit more than one innings, so a page left open all day stays light

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** balls are kept newest first. */
export const addBall = (balls, ball) => [ball, ...balls].slice(0, FEED_LIMIT);

/** Adds a line of commentary that came later than its ball. */
export const addCommentary = (balls, { seq, commentary, commentaryBy }) =>
  balls.map((ball) => (ball.seq === seq ? { ...ball, commentary, commentaryBy } : ball));

/** mark: short text for the small plate. kind: picks the colour. text: the full words. */
export function describe(ball) {
  const { bat, extra, total } = ball.runs;
  if (ball.wicket) return { mark: 'W', kind: 'wicket', text: `WICKET! ${ball.wicket.player}, ${ball.wicket.how}` };
  if (ball.extraType === 'wide') return { mark: `${total}wd`, kind: 'extra', text: plural(extra, 'wide') };
  if (ball.extraType === 'noball') {
    if (bat === 4) return { mark: `${total}nb`, kind: 'four', text: 'FOUR off a no-ball' };
    if (bat === 6) return { mark: `${total}nb`, kind: 'six', text: 'SIX off a no-ball' };
    return { mark: `${total}nb`, kind: 'extra', text: bat ? `No-ball, ${plural(bat, 'run')}` : 'No-ball' };
  }
  if (ball.extraType === 'bye') return { mark: `${total}b`, kind: 'extra', text: plural(extra, 'bye') };
  if (ball.extraType === 'legbye') return { mark: `${total}lb`, kind: 'extra', text: plural(extra, 'leg bye') };
  if (bat === 6) return { mark: '6', kind: 'six', text: 'SIX' };
  if (bat === 4) return { mark: '4', kind: 'four', text: 'FOUR' };
  return { mark: String(bat), kind: bat ? 'run' : 'dot', text: bat ? plural(bat, 'run') : 'No run' };
}

/** The line shown when an over, an innings or the match ends. Otherwise null. */
export function breakText(ball) {
  const { batting, runs, wickets } = ball.score;
  if (ball.result) return `Match over. ${ball.result}`;
  if (ball.inningsEnd) return `End of innings. ${batting} ${runs}/${wickets}`;
  if (ball.overEnd) return `End of over ${ball.over}. ${batting} ${runs}/${wickets}`;
  return null;
}

/** What a screen reader should say: only wickets and the end of an over, innings or match. */
export function announcement(ball) {
  return [ball.wicket && `${describe(ball).text}.`, breakText(ball)].filter(Boolean).join(' ');
}

/** Balls of the current over, oldest first. */
export function thisOver(balls) {
  const now = balls[0];
  return balls
    .filter((b) => b.loop === now.loop && b.innings === now.innings && b.over === now.over)
    .reverse();
}

/** One sentence about where the match stands. The name of the batting team is always shown just above it. */
export function situation(ball, teams) {
  const { bowling, runs, runRate, target, ballsLeft } = ball.score;
  if (ball.result) return ball.result;
  if (target !== null) {
    return `Need ${target - runs} from ${plural(ballsLeft, 'ball')}`;
  }
  if (ball.inningsEnd) return `Innings break. ${teams[bowling].name} need ${runs + 1} to win`;
  return `Batting first, scoring ${runRate.toFixed(1)} an over`;
}

// SIX and OUT: how long after its ball the wipe starts, and how long it takes. The next ball comes after 2.5 s, so it must be
// over by 2.4 s. A six has just landed and its fireworks have started; for a wicket the stumps have fallen.
export const SWEEP_WAIT_MS = { six: 1350, wicket: 1150 };
export const SWEEP_MS = 1000;

/** The line under SIX or OUT. card: the scorecard after this ball. Without it only the name is shown. */
export function momentText(ball, card) {
  const batter = card?.seq === ball.seq && card.innings[ball.innings - 1].batters.find((b) => b.name === ball.striker);
  if (!batter) return ball.striker;
  return ball.wicket ? `${batter.name} ${batter.runs} off ${batter.balls}` : `${batter.name} moves to ${batter.runs}`;
}

/**
 * What the scoreboard needs, taken from a saved scorecard. For a page that has no balls yet, or no internet.
 * null before the first ball of a match.
 */
export function ballFromCard(card) {
  const innings = card?.innings.findLast((i) => i.batters.length > 0);
  if (!innings) return null;
  const { number, batting, runs, wickets, overs, runRate, target } = innings;
  const [full, part] = overs.split('.').map(Number);
  const ballsLeft = 120 - full * 6 - part;
  return {
    result: card.result, inningsEnd: Boolean(card.result) || wickets === 10 || ballsLeft === 0,
    score: { innings: number, batting, bowling: batting === 'PUN' ? 'CHE' : 'PUN', runs, wickets, overs, runRate, target, ballsLeft },
  };
}

/** The next over that can be predicted after this ball, or null during the last over of the match. */
export function nextOver(ball) {
  if (!ball) return { loop: 1, innings: 1, over: 1 }; // nothing bowled yet
  const { loop, innings, over } = ball;
  if (ball.result) return { loop: loop + 1, innings: 1, over: 1 };
  if (innings === 1 && (ball.inningsEnd || over === 20)) return { loop, innings: 2, over: 1 };
  return over === 20 ? null : { loop, innings, over: over + 1 };
}

export const sameOver = (a, b) => a.loop === b.loop && a.innings === b.innings && a.over === b.over;

/** How long the next over stays open. over: the balls of the current over. */
export function lockText(ball, over) {
  if (!ball) return 'Locks with the first ball of the match.';
  const left = ball.inningsEnd ? 0 : 6 - over.filter((b) => b.legal).length;
  return left === 0 ? 'Locks with the next ball.' : `Locks after ${plural(left, 'more ball')}.`;
}

export function resultText({ status, runs, points }) {
  if (status === 'waiting') return 'Waiting';
  if (status === 'void') return 'Not bowled';
  return `${plural(runs, 'run')}, ${plural(points, 'point')}`;
}

/** "3:45 PM", or "24 Dec, 3:45 PM" if it was not today. */
export function timeText(at, now = new Date()) {
  const date = new Date(at);
  const time = date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time}`;
}

/** Adds chat messages to the list. Each id appears once, oldest first, and only the newest 200 stay. */
export function mergeMessages(old, incoming) {
  const byId = new Map([...(old ?? []), ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-200);
}
