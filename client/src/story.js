// Turns the balls of one match into what the page shows: overs, big moments, the race and a batter's innings.
// Pure functions: no React, no network. "balls" is always oldest first here.

/**
 * Adds one ball to the balls of this match. The first ball of a match starts a new list. If a ball in between is
 * missing nothing changes: an older list is fine, a wrong one is not.
 */
export function addToMatch(balls, ball) {
  if (ball.index === 0) return [ball];
  return balls?.at(-1)?.seq === ball.seq - 1 ? [...balls, ball] : balls;
}

/**
 * What we can show before the whole match is here. balls: the newest ones, newest first, perhaps also from the match before.
 * Gives this match, oldest first. An over we have only the end of is left out, because its runs would be wrong.
 */
export function latestOvers(balls) {
  const now = balls[0];
  const mine = balls.filter((ball) => ball.loop === now.loop).reverse();
  if (mine[0].index === 0 || overKey(mine[0]) === overKey(now)) return mine;
  return mine.filter((ball) => overKey(ball) !== overKey(mine[0]));
}

/** The number to ask the server for, so that the answer begins with the first ball of this ball's match. */
export const beforeMatch = (ball) => ball.seq - ball.index - 1;

const FILTERS = {
  all: () => true,
  boundaries: (ball) => ball.runs.bat === 4 || ball.runs.bat === 6,
  wickets: (ball) => Boolean(ball.wicket),
};

/** The overs, newest first. filter: which balls to list. An over with none of them is left out, but its totals always count every ball. */
export function oversOf(balls, filter = 'all') {
  const overs = new Map();
  for (const ball of balls) {
    const key = overKey(ball);
    if (!overs.has(key)) overs.set(key, []);
    overs.get(key).push(ball);
  }
  return [...overs].reverse().map(([key, all]) => ({
    key, over: all[0].over, bowler: all[0].bowler, last: all.at(-1),
    runs: all.reduce((sum, ball) => sum + ball.runs.total, 0),
    wickets: all.filter((ball) => ball.wicket).length,
    balls: all.filter(FILTERS[filter]).reverse(),
  })).filter((over) => over.balls.length > 0);
}
export const overKey = (ball) => `${ball.innings}-${ball.over}`;

/** Wickets, sixes and every 50 runs of a batter, newest first. Fifties only if we have the match from its first ball: else we can't count them. */
export function momentsOf(balls) {
  const moments = [], runs = {}, isWhole = balls[0]?.index === 0;
  for (const ball of balls) {
    const who = `${ball.innings}-${ball.striker}`;
    const before = runs[who] ?? 0, after = before + ball.runs.bat;
    runs[who] = after;
    const add = (kind, title, text) => moments.push({ id: `${ball.seq}${kind}`, kind, title, text, ball });
    if (ball.runs.bat === 6) add('six', '6', surname(ball.striker));
    const milestone = Math.floor(after / 50) * 50;
    if (isWhole && milestone > before) add('fifty', String(milestone), `${surname(ball.striker)} gets there`);
    if (ball.wicket) add('wicket', 'Out', `${surname(ball.wicket.player)}, ${ball.wicket.how}`);
  }
  return moments.reverse();
}
export const surname = (name) => name.split(' ').at(-1);

/** For the race chart. One list for each innings, with one step for each ball: { legal, runs, out }. legal: legal balls so far. */
export function raceOf(balls) {
  const race = [[], []];
  for (const ball of balls) {
    const steps = race[ball.innings - 1];
    steps.push({ legal: (steps.at(-1)?.legal ?? 0) + (ball.legal ? 1 : 0), runs: ball.score.runs, out: Boolean(ball.wicket) });
  }
  return race;
}

/** The score of an innings after this many legal balls, or its last score if it ended earlier. */
export const runsAfter = (steps, legal) => steps.findLast((step) => step.legal <= legal)?.runs ?? 0;

/** How a batter's runs were made: dot balls, and the runs that came in ones, twos, threes, fours and sixes. */
export function scoringOf(balls, innings, name) {
  const faced = balls.filter((ball) => ball.innings === innings && ball.striker === name && ball.extraType !== 'wide');
  return {
    dots: faced.filter((ball) => ball.runs.bat === 0).length,
    parts: [1, 2, 3, 4, 6]
      .map((value) => ({ value, runs: value * faced.filter((ball) => ball.runs.bat === value).length }))
      .filter((part) => part.runs > 0),
  };
}

/** What happened in the balls that came back after a reconnect. null if it was too short to mention. */
export function missedOf(balls) {
  if (balls.length < 3) return null;
  return {
    balls: balls.length,
    runs: balls.reduce((sum, ball) => sum + ball.runs.total, 0),
    wickets: balls.filter((ball) => ball.wicket).length,
    boundaries: balls.filter(FILTERS.boundaries).length,
  };
}

/** The time of day in the stadium: 0 afternoon, 0.5 sunset, 1 night. It follows the overs, so every fan sees the same sky. */
export function dayOf({ innings, ballsLeft }) {
  const part = Math.floor((120 - ballsLeft) / 6) / 20; // in whole overs, because the picture is only painted again after an over
  return innings === 1 ? part * 0.52 : 0.54 + part * 0.46;
}
