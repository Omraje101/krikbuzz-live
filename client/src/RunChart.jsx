import { useEffect, useRef, useState } from 'react';
import { TEAMS } from '../../server/teams.js';
import { plural } from './match.js';
import { TeamChip } from './Scoreboard.jsx';

const SIDES = ['PUN', 'CHE']; // Pune always bats first
const OVERS = 20;
const SIDE = 18;   // room on the left for the "10"
const HALF = 92;   // height for the bars of one team
const AXIS = 22;   // the strip with the over numbers, between the two teams
const BALL = 11;   // height for one wicket mark
const FULL = 15;   // a bar never fills the chart with fewer runs than this

const inWords = (over) => (over ? plural(over.runs, 'run') + (over.wickets ? `, ${plural(over.wickets, 'wicket')}` : '') : 'Not bowled yet');

/** overs: see overs.js, or null while it loads. Pune's bars grow up from the over numbers, Chennai's grow down. */
export default function RunChart({ overs, error }) {
  const [picked, setPicked] = useState(null); // an over number, or null to follow the match
  const [box, width] = useWidth();
  const [first, second] = overs?.innings ?? [[], []];
  const latest = second.length || first.length || 1;
  const shown = picked ?? latest;
  const column = (width - SIDE) / OVERS;

  // One scale for both teams, so their bars can be compared. It leaves room for the wicket marks.
  const perRun = Math.min(...[{ runs: FULL, wickets: 0 }, ...first, ...second]
    .filter((o) => o.runs > 0).map((o) => (HALF - 4 - o.wickets * BALL) / o.runs));

  // A finger does not always move the slider by itself (iPhone), so the tapped place is read here too.
  function tap(event) {
    const { left } = event.currentTarget.getBoundingClientRect();
    setPicked(Math.min(OVERS, Math.max(1, Math.ceil((event.clientX - left) / column))));
  }

  return (
    <section className="chart" aria-label="Run chart">
      <div className="chart-head"><h3>Runs in each over</h3><p>Over <strong>{shown}</strong></p></div>
      <dl>
        {[first, second].map((list, i) => (
          <div key={SIDES[i]}><dt><TeamChip team={SIDES[i]} />{TEAMS[SIDES[i]].name}</dt><dd>{overs ? inWords(list[shown - 1]) : 'Loading...'}</dd></div>
        ))}
      </dl>
      <div className="plot" ref={box} style={{ '--column': `${column}px`, '--side': `${SIDE}px` }}>
        <svg width={width} height={2 * HALF + AXIS} aria-hidden="true">
          <rect className="band" x={SIDE + (shown - 1) * column} width={column} height="100%" />
          {[HALF - 10 * perRun, HALF + AXIS + 10 * perRun].map((y) => (
            <g key={y} className="ten"><path d={`M${SIDE} ${y}H${width}`} /><text y={y + 4}>10</text></g>
          ))}
          <rect className="axis" x={SIDE} y={HALF} width={width - SIDE} height={AXIS} />
          {Array.from({ length: OVERS }, (_, i) => (
            <g key={i} transform={`translate(${SIDE + i * column} 0)`}>
              <Bar over={first[i]} team="pun" {...{ column, perRun }} />
              <Bar over={second[i]} team="che" down {...{ column, perRun }} />
              {i + 1 === shown && <rect className="plate-now" x="1" y={HALF + 2} width={column - 2} height={AXIS - 4} rx="2" />}
              <text className={i + 1 === shown ? 'number now' : 'number'} x={column / 2} y={HALF + 16}>{i + 1}</text>
            </g>
          ))}
        </svg>
        {/* An invisible slider over the drawing: it gives us touch, arrow keys and screen readers for free. */}
        <input type="range" min="1" max={OVERS} value={shown} aria-label="Over" onClick={tap}
          aria-valuetext={`Over ${shown}. Pune: ${inWords(first[shown - 1])}. Chennai: ${inWords(second[shown - 1])}.`}
          onChange={(event) => setPicked(Number(event.target.value))} />
      </div>
      <p className="key">
        <svg width="10" height="10" aria-hidden="true"><circle className="out" cx="5" cy="5" r="4" /></svg> is a wicket.
        {error && !overs ? ' The chart could not load. It tries again by itself.' : ' Tap an over to see it.'}
        {picked !== null && <button className="link" onClick={() => setPicked(null)}>Show latest over</button>}
      </p>
      {overs && <p className="sr-only">{[first, second].map((list, i) => summaryOf(TEAMS[SIDES[i]].name, list)).join(' ')}</p>}
    </section>
  );
}

/** One painted bar with a ball at its end for each wicket. down: for the team below the over numbers. */
function Bar({ over, team, down, column, perRun }) {
  if (!over) return null;
  const height = over.runs * perRun;
  const barWidth = Math.min(column - 4, 24);
  const middle = column / 2;
  const at = (distance) => (down ? HALF + AXIS + distance : HALF - distance); // distance from the over numbers
  return (
    <>
      {over.runs > 0 && <rect className={team} x={middle - barWidth / 2} y={down ? at(0) : at(height)} width={barWidth} height={height} />}
      {Array.from({ length: over.wickets }, (_, i) => <circle key={i} className="out" cx={middle} cy={at(height + BALL * (i + 0.5) + 1)} r="4" />)}
    </>
  );
}

/** The whole chart in words, for screen readers. */
export function summaryOf(team, list) {
  if (list.length === 0) return `${team} have not batted yet.`;
  const runs = list.reduce((sum, o) => sum + o.runs, 0);
  const best = list.reduce((a, b) => (b.runs > a.runs ? b : a));
  const wickets = list.flatMap((o, i) => (o.wickets ? [i + 1] : []));
  return `${team}: ${plural(runs, 'run')} in ${plural(list.length, 'over')}. Most in over ${list.indexOf(best) + 1}, with ${best.runs}. ${wickets.length ? `Wickets in over ${wickets.join(', ')}.` : 'No wickets.'}`;
}

/** The real width of an element, so the drawing is sharp and its text keeps its size on every screen. */
function useWidth() {
  const box = useRef(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width) setWidth(entry.contentRect.width); });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return [box, width];
}
