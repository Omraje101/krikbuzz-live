// The innings summary: one sentence and three highlights when an innings ends. Code finds the facts, the AI only words
// them, and code checks every number and name. There are only 12 (six matches, two innings), written once and kept.
import { playMatch } from './engine.js';
import { overTotals, plural } from './queries.js';
import { scorecardOf } from './scorecard.js';
import { TEAMS } from './teams.js';

const PAUSE_MS = 30_000;
const ROUNDS = 5;          // so an AI that never gets one right is not asked for ever
const TIMEOUT_MS = 40_000; // nobody is waiting for this answer
const MAX_LENGTH = 160;

/**
 * The facts of one innings. balls: the balls of that innings.
 * say: every number the AI may use, each with its unit, like "42 runs". must: what a line has to contain. plain: the line without AI.
 */
export function factsOf(balls) {
  const innings = scorecardOf(balls).innings[balls[0].innings - 1];
  const last = balls.at(-1);
  const top = [...innings.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bowler = [...innings.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const over = [...overTotals(balls)].sort((a, b) => b.runs - a.runs)[0];
  const overs = `${innings.overs.replace('.0', '')} overs`;
  const { runs, wickets, team } = innings;
  const next = last.result ? `${last.result}.` : `${TEAMS[last.score.bowling].name} need ${runs + 1} to win.`;
  return [
    { id: 'innings', names: [team], say: [`${runs}/${wickets}`, overs], must: [team, `${runs}/${wickets}`], plain: `${team} finished on ${runs}/${wickets} in ${overs}.`, next },
    { id: 'top scorer', names: [top.name], say: [plural(top.runs, 'run'), plural(top.balls, 'ball'), plural(top.fours, 'four'), plural(top.sixes, 'six')],
      must: [plural(top.runs, 'run')], plain: `${top.name} top-scored with ${plural(top.runs, 'run')} from ${plural(top.balls, 'ball')}.` },
    { id: 'best bowler', names: [bowler.name], say: [plural(bowler.wickets, 'wicket'), plural(bowler.runs, 'run'), `${bowler.overs.replace('.0', '')} overs`],
      must: [plural(bowler.wickets, 'wicket')], plain: `${bowler.name} was the best bowler with ${plural(bowler.wickets, 'wicket')} for ${plural(bowler.runs, 'run')}.` },
    { id: 'biggest over', names: [over.bowler], say: [`over ${over.over}`, plural(over.runs, 'run')],
      must: [`over ${over.over}`, plural(over.runs, 'run')], plain: `The biggest over was over ${over.over}, bowled by ${over.bowler}, with ${plural(over.runs, 'run')}.` },
  ];
}

const NUMBER_WORDS = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|hundred|half|double|triple|pair|both|dozen|several|few|many|fours|sixes|first|second|third|century|duck)\b/i;
// Claims the facts do not make: results, records, and how the runs were scored.
const INVENTED = /\b(won|wins?|winning|lost|loses?|losing|beat\w*|defeat\w*|victor\w*|chas\w*|defend\w*|target|record|history|career|season|crowd|fans|pitch|captain|partnership|collapse\w*|maiden|hat-?trick|fastest|slowest|smash\w*|slam\w*|blast\w*|hammer\w*|thrash\w*|dominat\w*|destroy\w*|massive|huge|brilliant\w*|superb\w*|death|powerplay|late|early|quick\w*|slow\w*|boundar\w*|unbeaten|not out|dismiss\w*|caught|bowled out|all out|economical\w*|expensive)\b/i;

/** Returns what is wrong with a line, or null when every number and name in it belongs to this fact. */
export function lineProblem(fact, line) {
  if (typeof line !== 'string' || line.length < 15 || line.length > MAX_LENGTH || !/^[\x20-\x7e]+$/.test(line)) return 'not a line';
  if (!/^[A-Z].*[.!]$/.test(line) || /[.!?]\s/.test(line)) return 'not one sentence';
  // Take out the numbers that are allowed, together with their unit. Whatever number is left is wrong, or about the wrong thing.
  let rest = line;
  for (const phrase of [...fact.say].sort((a, b) => b.length - a.length)) rest = rest.replace(new RegExp(`(?<![\\d./])\\b${phrase}\\b(?![/]|\\.\\d)`, 'gi'), '');
  if (/\d/.test(rest) || NUMBER_WORDS.test(rest)) return 'wrong number';
  if (INVENTED.test(rest)) return 'invented detail';
  const names = fact.names.flatMap((n) => n.split(' '));
  const capitals = rest.match(/(?<!^)\b[A-Z][A-Za-z]*|^[A-Z][a-z]*(?='s)/g) ?? [];
  const all = Object.values(TEAMS).flatMap((t) => [t.name, ...t.players]).flatMap((n) => n.split(' '));
  if (capitals.some((w) => !names.includes(w)) || all.some((w) => !names.includes(w) && new RegExp(`\\b${w}\\b`).test(rest))) return 'wrong name';
  if (!names.some((n) => rest.includes(n)) || fact.must.some((m) => !line.toLowerCase().includes(m.toLowerCase()))) return 'leaves out the main fact';
  return null;
}

/** What goes on the last ball of an innings. lines: one for each fact, in the same order. */
const summaryOf = (facts, lines, by) => ({ text: `${lines[0]} ${facts[0].next}`, highlights: lines.slice(1), by });

const SYSTEM = `You write the summary of a cricket innings. You get JSON with four facts. Write exactly one line for each fact.
Rules for every line:
- One sentence, under 130 characters, plain lively English, ending with a full stop or "!".
- Use only the names and the numbers of that fact. Copy every number exactly as it is in "say", as digits and with its unit, like "42 runs". Write no other number, not even as a word.
- The line must contain everything in "must" and name who it is about.
- Never invent anything: no result, record, shot, speed, praise that needs other facts, or what happened before or after.
- Start every line in a different way.
The style, with invented names: "Lions closed the innings on 162/5 after 20 overs." "Shah led the batting with 51 runs from 38 balls."
"Rao did the damage with 3 wickets for 22 runs." "Everything went for runs in over 14, when Mehta gave away 19 runs."
Return the lines in the same order, each with the "id" of its fact.`;
const SCHEMA = { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, line: { type: 'string' } }, required: ['id', 'line'] } };

export function createSummaries({ store, llm, seeds, pauseMs = PAUSE_MS }) {
  const known = new Map();   // "seed:innings" -> summary written by the AI
  const innings = new Map(); // "seed:index of the last ball" -> { seed, number, facts }
  let timer = null, stopped = false;

  function prepare() {
    for (const seed of seeds) {
      const { balls } = playMatch(seed);
      for (const number of [1, 2]) {
        const part = balls.filter((b) => b.innings === number);
        innings.set(`${seed}:${balls.indexOf(part.at(-1))}`, { seed, number, facts: factsOf(part) });
      }
    }
  }

  /** { summary } for the last ball of an innings, otherwise null. Without an AI summary it is written by code, and says so. */
  function forBall({ seed, index }) {
    if (innings.size === 0) prepare();
    const found = innings.get(`${seed}:${index}`);
    if (!found) return null;
    return { summary: known.get(`${seed}:${found.number}`) ?? summaryOf(found.facts, found.facts.map((f) => f.plain), 'template') };
  }

  /** Two tries. All four lines must be right, or the template stays. */
  async function write({ seed, number, facts }) {
    for (let attempt = 1; attempt <= 2 && !stopped; attempt++) {
      const answer = await llm.ask({
        job: 'summary', system: SYSTEM, schema: SCHEMA, timeoutMs: TIMEOUT_MS, maxTokens: 500, temperature: 0.8, isValid: Array.isArray,
        data: facts.map(({ id, names, say, must }) => ({ id, names, say, must })),
      });
      const lines = facts.map(({ id }) => answer.find((a) => a?.id === id)?.line);
      const problem = facts.map((fact, i) => lineProblem(fact, lines[i])).find(Boolean);
      if (!problem) {
        const summary = summaryOf(facts, lines, 'ai');
        await store.saveSummary({ seed, innings: number, lines });
        known.set(`${seed}:${number}`, summary);
        return;
      }
      console.log(`summary ${seed}:${number} was not good enough: ${problem}`);
    }
  }

  async function work(round) {
    const missing = [...innings.values()].filter(({ seed, number }) => !known.has(`${seed}:${number}`));
    if (missing.length === 0) return console.log('innings summaries: all', innings.size, 'written by AI');
    if (round > ROUNDS * innings.size) return;
    try {
      await write(missing[round % missing.length]);
    } catch (err) {
      console.warn('innings summary will be tried again later:', err.message);
    }
    if (!stopped) timer = setTimeout(() => work(round + 1), pauseMs);
  }

  /** Call after the server is listening. */
  async function start() {
    try {
      if (innings.size === 0) prepare();
      for (const { seed, innings: number, lines } of await store.allSummaries()) {
        // Checked again: if the engine or the rules ever change, an old line may no longer be true.
        const found = [...innings.values()].find((i) => i.seed === seed && i.number === number);
        if (found && found.facts.every((fact, i) => !lineProblem(fact, lines[i]))) known.set(`${seed}:${number}`, summaryOf(found.facts, lines, 'ai'));
      }
    } catch (err) {
      console.error('loading innings summaries failed:', err.message);
    }
    if (llm && !stopped) timer = setTimeout(() => work(0), pauseMs);
  }

  return { forBall, start, stop() { stopped = true; clearTimeout(timer); } };
}
