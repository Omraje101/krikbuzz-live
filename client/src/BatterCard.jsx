import { useEffect, useRef } from 'react';
import { scoringOf, surname } from './story.js';

const NOT_YET = { runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: null }; // came in, but has not faced a ball

/**
 * One batter's innings, in a <dialog>: it keeps the keyboard inside, closes with Escape and gives the focus back.
 * who: { innings, name }. card: the scorecard. balls: every ball of this match, or null. Without them (offline) the dots and the bar are left out.
 */
export default function BatterCard({ who, card, balls, onClose }) {
  const dialog = useRef(null);
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  const batter = card.innings[who.innings - 1].batters.find((b) => b.name === who.name) ?? NOT_YET;
  const scoring = balls && scoringOf(balls, who.innings, who.name);

  return (
    // A click on the dark area around the card lands on the dialog itself.
    <dialog className="batter" ref={dialog} aria-labelledby="batter-name" onClose={onClose}
      onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="batter-head" data-name={surname(who.name)}>
        <h2 id="batter-name">{who.name}</h2>
        <p><strong>{batter.runs}</strong> <span className="sr-only">runs</span> off {batter.balls} {batter.balls === 1 ? 'ball' : 'balls'}</p>
      </div>
      <dl>
        <div><dt>Strike rate</dt><dd>{batter.strikeRate === null ? '-' : batter.strikeRate.toFixed(0)}</dd></div>
        <div><dt>Fours</dt><dd>{batter.fours}</dd></div>
        <div><dt>Sixes</dt><dd>{batter.sixes}</dd></div>
        {scoring && <div><dt>Dots</dt><dd>{scoring.dots}</dd></div>}
      </dl>
      {scoring?.parts.length > 0 && (
        <>
          <h3>How the runs came</h3>
          <ul className="scoring">
            {/* Each part is as wide as its share of the runs. */}
            {scoring.parts.map(({ value, runs }) => (
              <li key={value} className={`in${value}`} style={{ flexGrow: runs }}><b>{runs}</b><span>{value === 1 ? '1s' : `${value}s`}</span></li>
            ))}
          </ul>
        </>
      )}
      <button onClick={() => dialog.current.close()}>Close</button>
    </dialog>
  );
}
