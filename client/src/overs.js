// Runs and wickets of every over of the match, for the run chart. Pure functions: no React, no network.
// Shape: { seq, innings: [[{ runs, wickets }, ...], [...]] }. The first over of an innings is at place 0.

/**
 * Adds one ball, by the same rule as the scorecard: the first ball of a match starts again, and if a ball
 * in between is missing nothing changes. An older chart is fine, a wrong one is not.
 */
export function addToOvers(overs, ball) {
  if (ball.index === 0) overs = { seq: ball.seq - 1, innings: [[], []] };
  if (overs?.seq !== ball.seq - 1) return overs;
  const innings = overs.innings.map((list) => [...list]);
  const list = innings[ball.innings - 1];
  const { runs, wickets } = list[ball.over - 1] ?? { runs: 0, wickets: 0 };
  list[ball.over - 1] = { runs: runs + ball.runs.total, wickets: wickets + (ball.wicket ? 1 : 0) };
  return { seq: ball.seq, innings };
}

/** The number to ask the server for, so that the answer begins with the first ball of this ball's match. */
export const beforeMatch = (ball) => ball.seq - ball.index - 1;
