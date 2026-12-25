// The questions we can answer, worked out from the stored balls of one match. Pure code: no AI, no database.
// Every number a fan reads in an answer is counted here.
import { oversText } from './engine.js';
import { TEAMS } from './teams.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word === 'six' ? 'es' : 's'}`;
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const ORDINAL = { 1: 'first', 2: 'second' };

// ---------- counting ----------

export function battingFigures(balls) {
  const all = new Map();
  const get = (name) => all.get(name) ?? all.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }).get(name);
  for (const b of balls) {
    const batter = get(b.striker);
    batter.runs += b.runs.bat;
    if (b.extraType !== 'wide') batter.balls++; // a wide is not a ball faced
    if (b.runs.bat === 4) batter.fours++;
    if (b.runs.bat === 6) batter.sixes++;
    if (b.wicket) batter.out = b.wicket.how;
    for (const { name } of b.score.batters) get(name); // at the crease, maybe without a ball yet
  }
  return [...all.values()];
}

export function bowlingFigures(balls) {
  const all = new Map();
  for (const b of balls) {
    const bowler = all.get(b.bowler) ?? all.set(b.bowler, { name: b.bowler, wickets: 0, runs: 0, legalBalls: 0 }).get(b.bowler);
    bowler.runs += b.runs.bat + (b.extraType === 'wide' || b.extraType === 'noball' ? b.runs.extra : 0); // byes are not the bowler's fault
    if (b.legal) bowler.legalBalls++;
    if (b.wicket && b.wicket.how !== 'run out') bowler.wickets++;
  }
  return [...all.values()];
}

export function overTotals(balls) {
  const all = new Map();
  for (const b of balls) {
    const key = `${b.innings}-${b.over}`;
    const over = all.get(key) ?? all.set(key, { innings: b.innings, over: b.over, bowler: b.bowler, runs: 0, wickets: 0, done: false }).get(key);
    over.runs += b.runs.total;
    if (b.wicket) over.wickets++;
    over.done = b.overEnd || b.inningsEnd;
  }
  return [...all.values()];
}

/** Everybody who shares the best place. better(a, b) > 0 means a is better. */
function best(items, better) {
  const top = items.reduce((a, b) => (better(b, a) > 0 ? b : a));
  return items.filter((x) => better(x, top) === 0);
}

// ---------- names ----------

/** One wrong letter is fine in a name of four letters or more. Two would already turn "Virat" into "Vikrant". */
function close(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= (b.length > 3 ? 1 : 0);
}
const PLAYERS = Object.values(TEAMS).flatMap((t) => t.players);

/** "kale", "Arjun" or "arjun kale" give "Arjun Kale". Anything else gives null: every word must fit the same player. */
export function findPlayer(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return null;
  const exact = PLAYERS.filter((p) => words.every((w) => p.toLowerCase().split(' ').includes(w)));
  const found = exact.length ? exact : PLAYERS.filter((p) => words.every((w) => p.toLowerCase().split(' ').some((part) => close(w, part))));
  return found.length === 1 ? found[0] : null;
}

// ---------- answers ----------

const teamOf = (b) => TEAMS[b.score.batting].name;
const inningsName = (b) => `the ${ORDINAL[b.innings]} innings (${teamOf(b)} batting)`;

function scoreLine(last) {
  const { runs, wickets, overs } = last.score;
  const now = last.inningsEnd ? 'finished on' : 'are';
  return `${teamOf(last)} ${now} ${runs}/${wickets} ${last.inningsEnd ? 'in' : 'after'} ${overs} overs`;
}

/** q: { player, over, innings }. m: { balls, last, first, second, previous }, see answerQueries. */
const ANSWERS = {
  score({ first, second, last }) {
    if (!second.length) return `${scoreLine(last)}.`;
    return `${scoreLine(first.at(-1))}. ${scoreLine(last)}.${last.result ? ` ${last.result}.` : ''}`;
  },
  run_rate({ last }) {
    const { runRate, target, runs, ballsLeft } = last.score;
    const now = `${teamOf(last)} are scoring at ${runRate.toFixed(2)} runs an over.`;
    if (target === null || last.inningsEnd) return now;
    return `${now} They need ${(((target - runs) * 6) / ballsLeft).toFixed(2)} an over from here.`;
  },
  target({ last, first }) {
    if (last.result) return `The match is over. ${last.result}. The target was ${last.score.target}.`;
    if (last.score.target !== null) {
      const { target, runs, ballsLeft } = last.score;
      return `${teamOf(last)} need ${plural(target - runs, 'run')} from ${plural(ballsLeft, 'ball')}. The target is ${target}.`;
    }
    if (last.inningsEnd) return `${TEAMS[last.score.bowling].name} need ${first.at(-1).score.runs + 1} to win.`;
    return `There is no target yet, because the first innings is still on. ${scoreLine(last)}.`;
  },
  top_scorer({ balls }) {
    const top = best(battingFigures(balls), (a, b) => a.runs - b.runs);
    if (top[0].runs === 0) return 'Nobody has scored a run yet.';
    if (top.length > 1) return `${list(top.map((b) => b.name))} are the top scorers with ${plural(top[0].runs, 'run')} each.`;
    return `${top[0].name} is the top scorer with ${plural(top[0].runs, 'run')} from ${plural(top[0].balls, 'ball')}.`;
  },
  batter({ balls }, { player }) {
    const b = battingFigures(balls).find((x) => x.name === player);
    if (!b) return `${player} has not batted in this match.`;
    const state = b.out ? `out, ${b.out}` : 'not out';
    return `${player} has ${plural(b.runs, 'run')} from ${plural(b.balls, 'ball')}, with ${plural(b.fours, 'four')} and ${plural(b.sixes, 'six')} (${state}).`;
  },
  best_bowler({ balls }) {
    const top = best(bowlingFigures(balls), (a, b) => a.wickets - b.wickets || b.runs - a.runs);
    if (top[0].wickets === 0) return 'No bowler has taken a wicket yet.';
    const { wickets, runs } = top[0];
    return `${list(top.map((b) => b.name))} ${top.length > 1 ? 'have the best figures, each with' : 'has the best figures,'} ${plural(wickets, 'wicket')} for ${plural(runs, 'run')}.`;
  },
  bowler({ balls }, { player }) {
    const b = bowlingFigures(balls).find((x) => x.name === player);
    if (!b) return `${player} has not bowled in this match.`;
    return `${player} has taken ${plural(b.wickets, 'wicket')} for ${plural(b.runs, 'run')} in ${oversText(b.legalBalls)} overs.`;
  },
  boundaries({ balls }, { player }) {
    if (player) return ANSWERS.batter({ balls }, { player });
    return eachInnings(balls, (part) => `${plural(part.filter((b) => b.runs.bat === 4).length, 'four')} and ${plural(part.filter((b) => b.runs.bat === 6).length, 'six')}`);
  },
  extras({ balls }) {
    const NAMES = { wide: 'wides', noball: 'no-balls', bye: 'byes', legbye: 'leg byes' };
    return eachInnings(balls, (part) => {
      const sum = (type) => part.reduce((n, b) => n + (type && b.extraType !== type ? 0 : b.runs.extra), 0);
      const kinds = Object.keys(NAMES).filter((type) => sum(type) > 0).map((type) => `${NAMES[type]} ${sum(type)}`);
      return `${plural(sum(), 'extra')}${kinds.length ? ` (${kinds.join(', ')})` : ''}`;
    });
  },
  last_wicket({ balls }) {
    const b = balls.findLast((x) => x.wicket);
    if (!b) return 'No wicket has fallen yet.';
    return `The last wicket was ${wicketText(b)}, in ${inningsName(b)}.`;
  },
  all_wickets({ balls }) {
    if (!balls.some((b) => b.wicket)) return 'No wicket has fallen yet.';
    return eachInnings(balls, (part) => part.filter((b) => b.wicket).map(wicketText).join('; ') || 'no wickets');
  },
  over({ balls, last }, { over }) {
    if (!over) return 'Which over do you mean? Please write its number, like "over 5".';
    const all = overTotals(balls);
    let wanted = all.filter((o) => o.over === over);
    if (over === 'current') wanted = all.slice(-1);
    if (over === 'last') wanted = all.filter((o) => o.done).slice(-1);
    if (!wanted.length) return over === 'last' ? 'No over is finished yet.' : `Over ${over} has not been bowled in this match.`;
    return wanted.map((o) => `Over ${o.over} of the ${ORDINAL[o.innings]} innings, bowled by ${o.bowler}: ${plural(o.runs, 'run')} and ${plural(o.wickets, 'wicket')}${o.done ? '' : ' so far'}.`).join(' ');
  },
  expensive_over({ balls }) {
    const top = best(overTotals(balls), (a, b) => a.runs - b.runs);
    return `The most expensive over cost ${plural(top[0].runs, 'run')}: ${list(top.map((o) => `over ${o.over} of the ${ORDINAL[o.innings]} innings by ${o.bowler}`))}.`;
  },
  current_batters({ last }) {
    if (last.inningsEnd) return `Nobody is batting now, the ${ORDINAL[last.innings]} innings is over. ${scoreLine(last)}.`;
    const [a, b] = last.score.batters.map((x) => `${x.name} on ${x.runs} (${plural(x.balls, 'ball')})`);
    return `${a} and ${b} are batting.`;
  },
  compare_innings({ first, second, last }) {
    if (!second.length) return `Only the first innings has been played so far. ${scoreLine(last)}.`;
    const text = `${scoreLine(first.at(-1))}. ${scoreLine(last)}.`;
    if (last.result) return `${text} ${last.result}.`;
    const then = first.findLast((b) => b.score.overs === last.score.overs); // the same number of legal balls
    return then ? `${text} At the same point ${teamOf(then)} were ${then.score.runs}/${then.score.wickets}.` : text;
  },
  previous_result({ last, previous }) {
    const before = previous ? `The match before this one: ${previous.result}.` : 'No earlier match is stored.';
    return last?.result ? `This match has just finished: ${last.result}. ${before}` : before;
  },
};
export const QUERY_NAMES = Object.keys(ANSWERS);
export const NEEDS_PLAYER = ['batter', 'bowler'];

function wicketText(b) {
  const by = b.wicket.how === 'run out' ? '' : `, bowler ${b.bowler}`;
  return `${b.wicket.player} (${b.wicket.how}${by}) at ${b.score.runs}/${b.score.wickets} in over ${b.over}`;
}
function eachInnings(balls, text) {
  return [1, 2].map((n) => balls.filter((b) => b.innings === n)).filter((part) => part.length)
    .map((part) => `${teamOf(part[0])}: ${text(part)}.`).join(' ');
}

/** balls: everything stored for the match, oldest first, maybe from several loops. The newest loop is "this match". */
export function answerQueries(stored, queries) {
  const last = stored.at(-1);
  const now = stored.filter((b) => b.loop === last.loop);
  const previous = stored.findLast((b) => b.loop < last?.loop && b.result);
  const answers = queries.map((q) => {
    if (!last) return 'This match has not started yet.';
    const all = { last, previous, first: now.filter((b) => b.innings === 1), second: now.filter((b) => b.innings === 2) };
    const balls = q.innings ? now.filter((b) => b.innings === q.innings) : now;
    if (!balls.length) return `The ${ORDINAL[q.innings]} innings has not started yet.`;
    return ANSWERS[q.name]({ ...all, balls }, q);
  });
  return [...new Set(answers)].join(' ');
}
