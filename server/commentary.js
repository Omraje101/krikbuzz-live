// One line of commentary for every ball. The AI writes it once per script ball (seed + index), code checks it, and it is
// kept for ever. The demo plays the same five matches again and again, so after about 130 AI calls every ball has a line.
import { playMatch } from './engine.js';
import { TEAMS } from './teams.js';

const MAX_LENGTH = 140;
const OVERS_PER_CALL = 2;
const PAUSE_MS = 16_000;       // between calls: under 4 a minute
const RETRY_PAUSE_MS = 60_000; // after the AI failed or was full
const TIMEOUT_MS = 40_000;     // nobody is waiting for this answer
const FEED = 150;              // balls a fan can have on screen

// ---------- the facts, and the checks ----------

/** Everything the AI is told about one ball. Nothing else, so it has nothing else to write about. */
export const factsOf = (ball) => ({
  over: ball.label, batter: ball.striker, bowler: ball.bowler, runs: ball.runs.bat,
  extras: ball.extraType ? `${ball.runs.extra} ${ball.extraType}` : 'none',
  wicket: ball.wicket ? ball.wicket.how : 'none',
  score: `${ball.score.runs}/${ball.score.wickets}`,
});

const NUMBER_WORDS = {
  no: 0, zero: 0, nothing: 0, quiet: 0, dot: 0, scoreless: 0, one: 1, single: 1, two: 2, couple: 2, double: 2, brace: 2, three: 3, triple: 3,
  four: 4, fours: 4, five: 5, six: 6, sixes: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const WICKET_WORDS = /\b(wickets?|out|bowled|caught|catch|lbw|run out|dismiss\w*|departs?|falls?|fallen|gone|stumped|trapped)\b/i;
const HOW = { bowled: /\bbowled\b/i, caught: /\bcaught\b/i, lbw: /\blbw\b/i, 'run out': /\brun out\b/i };
const EXTRA = { wide: /\bwides?\b/i, noball: /\bno[- ]balls?\b/i, bye: /(?<!leg[- ])\bbyes?\b/i, legbye: /\bleg[- ]byes?\b/i };
// Things the ball data does not say, so a line with one of these is invented.
const INVENTED = new RegExp(`\\b(${[
  'drives?|drove|driven|pull(?:s|ed)?|cuts?|sweeps?|swept|flicks?|flicked|hooks?|hooked|lofts?|lofted|glances?|nudges?|nudged|taps?|tapped|smash\\w*|slog\\w*|edges?|edged|blocks?|blocked|defends?|defended|leaves|middle[ds]?',
  'cover|covers|point|midwicket|mid|slips?|gully|third|fine|square|long|deep|straight|off[- ]side|leg side|legside|fielders?|keeper|boundary rider|ropes?|gap|ground|air|stands',
  'yorker|bouncer|full|short|length|swing\\w*|spin\\w*|pace|seam\\w*|turn\\w*|googly|slower|quick\\w*|fast|line',
  'massive|huge|big|enormous|giant|monster|towering|hard|gentle|loose|poor|perfect|brilliant\\w*|superb\\w*',
  'crowd|fans|stadium|pitch|weather|captain|coach|umpire|review|stumps',
  'again|another|consecutive|successive|first|second|last|previous|earlier|maiden|hat-?trick|milestone|century|fifty|partnership|career|season|history|record|today|tonight|need\\w*|target|win\\w*|lose\\w*',
].join('|')})\\b`, 'i');

const allNames = new Set(Object.values(TEAMS).flatMap((t) => t.players).flatMap((p) => p.split(' ')));
const STARTS = new Set(['A', 'An', 'The', 'No', 'Just', 'Only', 'Wide', 'Wides', 'Single', 'Dot', 'Out', 'Wicket', 'Four', 'Six', 'Two', 'Three', 'One', 'Five', 'Bye', 'Leg', 'It', 'That', 'Nothing', 'Too']);
const SHOUTS = new Set(['FOUR', 'SIX', 'OUT', 'WICKET', 'LBW']);

/** Returns what is wrong with a line, or null when every claim in it is backed by the ball. */
export function lineProblem(ball, line) {
  if (typeof line !== 'string' || line !== line.trim() || line.length < 10) return 'not a line';
  if (line.length >= MAX_LENGTH) return 'too long';
  if (!/^[\x20-\x7e]+$/.test(line)) return 'unusual characters';
  const { bat, extra, total } = ball.runs;
  const { runs, wickets } = ball.score;
  const [first, last] = ball.striker.split(' ');

  // Take out the ball's own label and score. They must be exact, and only written like "3.1" and "28/1".
  const rest = line.replace(/\d+\.\d+/g, (x) => (x === ball.label ? '' : x)).replace(/\d+\/\d+/g, (x) => (x === `${runs}/${wickets}` ? '' : x));
  if (!/^[^.!?]+[.!?]$/.test(rest)) return 'not one sentence, or a wrong label';

  // Any other number may only be the runs of this ball, as digits or as a word.
  const words = rest.toLowerCase().replace(/\bno[- ]balls?\b/g, '').match(/[a-z]+/g) ?? [];
  if (/\ba run\b(?! out)/i.test(rest)) words.push('one');
  const numbers = [...(rest.match(/\d+/g) ?? []).map(Number), ...words.filter((w) => Object.hasOwn(NUMBER_WORDS, w)).map((w) => NUMBER_WORDS[w])];
  if (rest.includes('/') || numbers.some((n) => (n === 0 ? total !== 0 : ![bat, extra, total].includes(n)))) return 'wrong number';
  if (/\b(eleven|twelve|\w+teen|twenty|thirty|forty|sixty|seventy|eighty|ninety|hundred|half|pair|few|several|many|dozen)\b/i.test(rest)) return 'wrong number';
  if (/\b(fours?|4)\b/i.test(rest) && bat !== 4) return 'false four';
  if (/\b(six|sixes|maximum|6)\b/i.test(rest) && bat !== 6) return 'false six';
  if (/\bboundar(y|ies)\b/i.test(rest) && bat !== 4 && bat !== 6) return 'false boundary';

  if (ball.wicket) {
    if (Object.entries(HOW).some(([how, word]) => word.test(rest) !== (how === ball.wicket.how))) return 'wrong kind of wicket';
  } else if (WICKET_WORDS.test(rest)) return 'false wicket';
  if (Object.entries(EXTRA).some(([type, word]) => word.test(rest) !== (type === ball.extraType))) return 'wrong extras';

  if (/\b(ends?|ending|finish\w*|closes?|closing|wraps?)\b/i.test(rest) && !ball.overEnd) return 'false end of the over';
  if (/\btrade[sd]?\b/i.test(rest)) return 'odd wording'; // a batter and a bowler do not trade runs

  // It must also say what happened. "Perumal bowls to Sathe." is true but useless.
  if (bat >= 4 && !/\b(four|six|maximum|boundary|4|6)\b/i.test(rest)) return 'leaves out the four or six';
  if (!ball.wicket && !ball.extraType && numbers.length === 0 && bat < 4) return 'does not say what happened';

  // Names: every word with a capital letter must be a name from this ball.
  const names = new Set([first, last, ...ball.bowler.split(' ')]);
  const capitals = rest.match(/\b[A-Z][A-Za-z]*/g) ?? [];
  const startsWith = rest.trim().match(/^[A-Z][A-Za-z]*/)?.[0];
  for (const word of capitals) {
    if (names.has(word) || SHOUTS.has(word)) continue;
    if (word === startsWith && STARTS.has(word) && !allNames.has(word)) continue;
    return 'wrong name';
  }
  if (![last, ball.bowler.split(' ')[1]].some((n) => rest.includes(n))) return 'nobody is named';
  if (new RegExp(`\\b${last} (to|bowls|bowling|delivers|concedes|gives)\\b`).test(rest)) return 'batter and bowler swapped';
  // "leg bye" and "run out" contain words from the invented list, so take them out first.
  if (INVENTED.test(rest.replace(/\bleg[- ]byes?\b|\brun out\b/gi, ''))) return 'invented detail';
  return null;
}

const EXTRA_NAME = { wide: 'wide', noball: 'no-ball', bye: 'bye', legbye: 'leg bye' };
/** A plain line written by code, for when the AI could not write a correct one. Always marked as a template. */
export function templateLine(ball) {
  const { bat, extra } = ball.runs;
  const run = (n) => (n === 0 ? 'no run' : n === 4 ? 'FOUR' : n === 6 ? 'SIX' : `${n} run${n === 1 ? '' : 's'}`);
  let what = run(bat);
  if (ball.wicket) what = ball.wicket.how === 'run out' ? 'run out' : `OUT, ${ball.wicket.how}`;
  else if (ball.extraType === 'noball') what = bat ? `no-ball and ${run(bat)}` : 'no-ball';
  else if (ball.extraType) what = `${extra} ${EXTRA_NAME[ball.extraType]}${extra === 1 ? '' : 's'}`;
  return `${ball.bowler} to ${ball.striker}, ${what}, and the score is ${ball.score.runs}/${ball.score.wickets}.`;
}

// ---------- the job ----------

const SYSTEM = `You write cricket commentary. For each ball in the JSON write one line, using ONLY the facts of that ball.
Rules for every line:
- Exactly one sentence, so never write "FOUR!" or "SIX!" as a sentence of its own. Under 120 characters, plain English, ending with a full stop or "!".
- Name the batter or the bowler with the exact spelling given. Use no other names.
- The batter faces, the bowler bowls. Never swap them.
- Numbers: only the runs or extras of that ball, and the score exactly as given, like 28/1. No other numbers.
- Say four, six, wide, no-ball, bye, leg bye or a kind of wicket only if the facts say it, and then always say it.
- Never invent anything: no shot names, direction, fielders, type of delivery, crowd, history, milestones or predictions.
- Do not say how big, hard, good or bad anything was. The facts don't tell you.
- Sound like a person, not a form. Usually use only the surname. Vary who comes first and how the sentence is built:
  no two lines in a row may have the same pattern. Mention the score in about one line out of three, not in all.
  Calm for a dot ball, excited for a four, six or wicket.
- The style, with invented names: "Rao keeps Shah quiet." "Shah takes a single off Rao, 40/2 now." "SIX, and Shah has taken on Rao!"
  "Nothing doing for Shah there." "Rao strikes, and Shah is caught!" "Rao sends down a wide."
Return the lines in the same order, each with the "id" of its ball.`;
const SCHEMA = {
  type: 'array',
  items: { type: 'object', properties: { id: { type: 'integer' }, line: { type: 'string' } }, required: ['id', 'line'] },
};

/**
 * matches: id -> { simulator }. seeds: all scripts, in the order they are played.
 * lineFor() is only a look in memory, so it can be used while a ball is being made.
 */
export function createCommentary({ store, llm, hub, matches, seeds, pauseMs = PAUSE_MS, retryPauseMs = RETRY_PAUSE_MS }) {
  const lines = new Map(); // "seed:index" -> { commentary, commentaryBy: 'ai' | 'template' }
  const scripts = new Map(); // seed -> balls
  let timer = null, stopped = false, sending = false;
  const key = (seed, index) => `${seed}:${index}`;
  const lineFor = ({ seed, index }) => lines.get(key(seed, index));

  function script(seed) {
    if (!scripts.has(seed)) scripts.set(seed, playMatch(seed).balls);
    return scripts.get(seed);
  }

  /** The next two overs that still miss lines: from what is on screen now, then the coming matches, then the rest. */
  function nextBatch() {
    const live = [...matches.values()].map((m) => m.simulator).filter((s) => s.running && s.last?.seed !== undefined);
    const places = [...live.map((s) => [s.last.seed, Math.max(0, s.last.index - 12)])]; // 12: the last two overs are still on screen
    const at = Math.max(0, seeds.indexOf(live[0]?.last.seed));
    for (const seed of [...seeds.slice(at), ...seeds.slice(0, at)]) places.push([seed, 0]);
    for (const [seed, from] of places) {
      const balls = script(seed);
      const start = balls.findIndex((ball, index) => index >= from && !lines.has(key(seed, index)));
      if (start < 0) continue;
      const { innings, over } = balls[start];
      return balls.map((ball, index) => ({ seed, index, ball })).filter(({ index, ball }) => index >= start
        && ball.innings === innings && ball.over < over + OVERS_PER_CALL && !lines.has(key(seed, index)));
    }
    return null;
  }

  async function write(batch) {
    const answer = await llm.ask({
      job: 'commentary', system: SYSTEM, schema: SCHEMA, timeoutMs: TIMEOUT_MS, maxTokens: 2000, temperature: 0.9,
      data: batch.map(({ index, ball }) => ({ id: index, ...factsOf(ball) })), isValid: Array.isArray,
    });
    const byId = new Map(answer.map((item) => [item?.id, item?.line]));
    return batch.map((item) => ({ ...item, line: byId.get(item.index), problem: lineProblem(item.ball, byId.get(item.index)) }));
  }

  /** Fills one batch. Every line that is not good gets one more try, and then a template. */
  async function fillBatch(batch) {
    const tried = await write(batch);
    const good = tried.filter((t) => !t.problem);
    await save(good, 'ai');
    const bad = tried.filter((t) => t.problem);
    if (bad.length === 0) return;
    const again = await write(bad); // if this call fails, the bad ones are simply still missing and come back later
    await save(again.filter((t) => !t.problem), 'ai');
    const hopeless = again.filter((t) => t.problem);
    await save(hopeless.map((t) => ({ ...t, line: templateLine(t.ball) })), 'template');
    for (const t of hopeless) console.log(`commentary template for ${key(t.seed, t.index)}: ${t.problem}`);
  }

  async function save(items, by) {
    if (items.length === 0) return;
    await store.saveCommentary(items.map(({ seed, index, line }) => ({ seed, index, text: line, by })));
    for (const { seed, index, line } of items) lines.set(key(seed, index), { commentary: line, commentaryBy: by });
    sendMissing();
  }

  /** Balls that went out before their line existed get it now, newest first and one at a time, so live balls are not held up. */
  async function sendMissing() {
    if (sending) return; // the one that is running will see the new lines too
    sending = true;
    try {
      for (const [matchId, { simulator }] of matches) {
        let ball;
        while (!stopped && (ball = hub.lastBallWhere(matchId, (b) => !b.commentary && lineFor(b)))) {
          const line = lineFor(ball);
          await store.addCommentary(matchId, ball.seq, line); // first saved, then shown, like the balls themselves
          hub.addCommentary(matchId, ball.seq, line, ball.seq > simulator.last.seq - FEED);
        }
      }
    } catch (err) {
      console.error('sending late commentary failed, will be tried after the next ball:', err.message);
    } finally { sending = false; }
  }

  const counts = () => {
    const all = [...lines.values()];
    const ai = all.filter((l) => l.commentaryBy === 'ai').length;
    return { ai, template: all.length - ai, missing: seeds.reduce((n, seed) => n + script(seed).length, 0) - all.length };
  };

  async function work() {
    let wait = pauseMs;
    try {
      const batch = nextBatch();
      if (!batch) return console.log('commentary is complete:', JSON.stringify(counts()));
      await fillBatch(batch);
      console.log('commentary:', JSON.stringify(counts()));
    } catch (err) {
      console.warn('commentary will be tried again later:', err.message);
      wait = retryPauseMs;
    }
    if (!stopped) timer = setTimeout(work, wait);
  }

  /** Call after the server is listening. Reads what earlier runs wrote, then goes on with what is missing. */
  async function start() {
    try {
      for (const { seed, index, text, by } of await store.allCommentary()) {
        // Checked again: if the engine or the rules ever change, an old line may no longer be true.
        const ball = seeds.includes(seed) ? script(seed)[index] : null;
        if (ball && !lineProblem(ball, text)) lines.set(key(seed, index), { commentary: text, commentaryBy: by });
      }
    } catch (err) {
      console.error('loading commentary failed:', err.message);
      if (!stopped) timer = setTimeout(start, retryPauseMs); // never write lines that may already exist
      return;
    }
    if (stopped) return;
    if (llm) console.log('commentary loaded:', JSON.stringify(counts()));
    sendMissing();
    if (llm) timer = setTimeout(work, pauseMs);
  }

  return { lineFor, start, sendMissing, counts, stop() { stopped = true; clearTimeout(timer); } };
}
