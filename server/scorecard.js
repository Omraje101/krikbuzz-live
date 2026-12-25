// The full scorecard, counted ball by ball. The server builds it from the stored balls. The page then adds each live
// ball with this same function, so a card stays up to date without asking the server again after every ball.
import { oversText, runRate } from './engine.js';
import { TEAMS } from './teams.js';

const EXTRAS = { wide: 'wides', noball: 'noBalls', bye: 'byes', legbye: 'legByes' };

const newInnings = (number, batting) => ({
  number, batting, team: TEAMS[batting].name, runs: 0, wickets: 0, overs: '0.0', runRate: 0, target: null,
  batters: [], yetToBat: [...TEAMS[batting].players],
  extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  fallOfWickets: [], bowlers: [],
});
export const newCard = (loop = 0) => ({ loop, seq: 0, result: null, innings: [newInnings(1, 'PUN'), newInnings(2, 'CHE')] });

function batterOf(innings, name) {
  let batter = innings.batters.find((b) => b.name === name);
  if (!batter) {
    batter = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: null, out: null, bowler: null };
    innings.batters.push(batter);
    innings.yetToBat = innings.yetToBat.filter((n) => n !== name);
  }
  return batter;
}
function bowlerOf(innings, name) {
  let bowler = innings.bowlers.find((b) => b.name === name);
  if (!bowler) innings.bowlers.push(bowler = { name, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, economy: null });
  return bowler;
}

/** Adds one ball. CHANGES the card and returns it. */
export function countBall(card, ball) {
  const innings = card.innings[ball.innings - 1];
  const { bat, extra } = ball.runs;
  const { score } = ball;
  card.seq = ball.seq;
  card.result = ball.result ?? null;
  Object.assign(innings, { runs: score.runs, wickets: score.wickets, overs: score.overs, runRate: score.runRate, target: score.target });

  const batter = batterOf(innings, ball.striker);
  batter.runs += bat;
  if (ball.extraType !== 'wide') batter.balls++; // a wide is not a ball faced
  if (bat === 4) batter.fours++;
  if (bat === 6) batter.sixes++;
  batter.strikeRate = batter.balls ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : null;

  const bowler = bowlerOf(innings, ball.bowler);
  const penalty = ball.extraType === 'wide' || ball.extraType === 'noball';
  bowler.runs += bat + (penalty ? extra : 0); // byes and leg byes are not the bowler's fault
  if (ball.legal) bowler.legalBalls++;
  bowler.overs = oversText(bowler.legalBalls);
  bowler.economy = bowler.legalBalls ? runRate(bowler.runs, bowler.legalBalls) : null;

  if (ball.extraType) {
    innings.extras.total += extra;
    innings.extras[EXTRAS[ball.extraType]] += extra;
  }
  if (ball.wicket) {
    batter.out = ball.wicket.how;
    if (ball.wicket.how !== 'run out') { // a run-out is not the bowler's wicket
      batter.bowler = ball.bowler;
      bowler.wickets++;
    }
    innings.fallOfWickets.push({ wicket: score.wickets, runs: score.runs, over: ball.label, player: ball.striker });
  }
  if (ball.summary) innings.summary = ball.summary; // on the last ball of an innings, see summary.js
  for (const { name } of score.batters) batterOf(innings, name); // at the crease, maybe without a ball yet
  return card;
}

/** balls: of one match (one loop), oldest first. */
export const scorecardOf = (balls) => balls.reduce(countBall, newCard(balls[0]?.loop));

/**
 * For the page: a new card with this ball added. The first ball of a match starts a new card.
 * If a ball in between is missing the card stays as it is: an older card is fine, a wrong one is not.
 */
export function addToCard(card, ball) {
  if (ball.index === 0) return countBall(newCard(ball.loop), ball);
  return ball.seq === card.seq + 1 ? countBall(structuredClone(card), ball) : card;
}
