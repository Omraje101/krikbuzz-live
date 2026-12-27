// The rules of the prediction bar. Pure functions: no React, no network. The server decides; this only says what it will accept.
import { nextOver, plural, sameOver } from './match.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

/** Legal balls still to come before the next over begins. over: the balls of the current over. */
export const ballsToCome = (ball, over) => (!ball || ball.inningsEnd ? 0 : 6 - over.filter((b) => b.legal).length);

/** No ball of the next match has been bowled: nothing is counting down yet. */
export const isBeforeMatch = (ball) => !ball || Boolean(ball.result);

/** How long the next over stays open. It closes with its own first ball, so after the sixth legal ball there is one last chance. */
export function lockText(ball, over) {
  if (isBeforeMatch(ball)) return 'Until the first ball';
  const left = ballsToCome(ball, over);
  return left === 0 ? 'Last chance' : `${plural(left, 'ball')} left`;
}

/** The question on the bar. next: from nextOver. */
export function questionText(ball, next) {
  if (isBeforeMatch(ball)) return 'First over: how many runs?';
  if (next.innings !== ball.innings) return 'Chase over 1: how many runs?';
  return 'Next over: how many runs?';
}

/** Why a pick can't be sent any more, or null while its over is still open. next: the over that is open now, or null. */
export function lateText({ over }, next) {
  if (next && sameOver(over, next)) return null;
  return `Over ${over.over} has already started, so your pick was not sent.`;
}

/** The newest of my predictions that was waiting before and has its result now. undefined if there is none. */
export function newResult(before, now) {
  return now.find((p) => p.status === 'scored' && before.some((old) => old.status === 'waiting' && sameOver(old, p)));
}

export const pointsText = (points) => (points ? `+${points} points` : 'No points this time');
