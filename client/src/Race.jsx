import { useEffect, useRef, useState } from 'react';
import { TeamChip } from './Scoreboard.jsx';
import { runsAfter } from './story.js';

const BALLS = 120;
const TOP = 10;    // room above the highest line for its number
const BOTTOM = 24; // room for the over numbers

/** Both innings as lines: legal balls to the right, runs up. race: from raceOf in story.js, or null while it loads. Also works from the saved copy, offline. */
export default function Race({ race, error }) {
  const [box, width] = useWidth();
  const height = Math.max(170, Math.min(280, width * 0.4));
  const [first, second] = race ?? [[], []];
  const chasing = second.length > 0;
  const now = chasing ? second : first;
  const most = Math.max(160, ...first.map((step) => step.runs), ...second.map((step) => step.runs));
  const x = (legal) => (legal / BALLS) * width;
  const y = (runs) => TOP + (1 - runs / most) * height;

  return (
    <section className="race" aria-labelledby="race-title">
      <h2 id="race-title">The race</h2>
      {!race && <p>{error ? 'The chart could not load. It tries again by itself.' : 'Loading...'}</p>}
      {race && (
        <p className="legend">
          {chasing && <span><TeamChip team="CHE" />Chennai {now.at(-1).runs}</span>}
          <span><TeamChip team="PUN" />{chasing ? `Pune at this stage ${runsAfter(first, now.at(-1).legal)}` : `Pune ${now.at(-1)?.runs ?? 0}`}</span>
        </p>
      )}
      <div ref={box}>
        <svg width={width} height={TOP + height + BOTTOM} aria-hidden="true">
          {[0, 50, 100, 150].map((runs) => (
            <g key={runs}><path className="grid" d={`M0 ${y(runs)}H${width}`} /><text x={width} y={y(runs) - 4} textAnchor="end">{runs}</text></g>
          ))}
          {[5, 10, 15, 20].map((over) => (
            <text key={over} x={x(over * 6)} y={TOP + height + 18} textAnchor={over === 20 ? 'end' : 'middle'}>{over} ov</text>
          ))}
          <Line steps={first} team="pun" isNow={!chasing} {...{ x, y }} />
          <Line steps={second} team="che" isNow={chasing} {...{ x, y }} />
        </svg>
      </div>
      <p className="key"><svg width="12" height="12" aria-hidden="true"><circle className="out" cx="6" cy="6" r="5" /></svg> is a wicket.</p>
    </section>
  );
}

/** isNow: the team that is batting. The space under its line is filled, and a dot marks where it stands. */
function Line({ steps, team, isNow, x, y }) {
  if (steps.length === 0) return null;
  const path = `M0 ${y(0)}` + steps.map((step) => `L${x(step.legal).toFixed(1)} ${y(step.runs).toFixed(1)}`).join('');
  const last = steps.at(-1);
  return (
    <g className={team}>
      {isNow && <path className="under" d={`${path}V${y(0)}Z`} />}
      <path className="line" d={path} />
      {steps.map((step, i) => step.out && <circle key={i} className="out" cx={x(step.legal)} cy={y(step.runs)} r="5" />)}
      {isNow && <circle className="now" cx={x(last.legal)} cy={y(last.runs)} r="6" />}
    </g>
  );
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
