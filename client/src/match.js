// Turns ball data into words and small lists. Pure functions: no React, no network.

const FEED_LIMIT = 150; // a bit more than one innings, so a page left open all day stays light

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** balls are kept newest first. */
export const addBall = (balls, ball) => [ball, ...balls].slice(0, FEED_LIMIT);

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
  return { mark: String(bat), kind: 'run', text: bat ? plural(bat, 'run') : 'No run' };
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

/** One sentence about where the match stands. */
export function situation(ball, teams) {
  const { batting, bowling, runs, target, ballsLeft } = ball.score;
  if (ball.result) return ball.result;
  if (target !== null) {
    return `${teams[batting].name} need ${plural(target - runs, 'run')} from ${plural(ballsLeft, 'ball')}`;
  }
  if (ball.inningsEnd) return `Innings break. ${teams[bowling].name} need ${runs + 1} to win`;
  return `${teams[batting].name} are batting first`;
}
