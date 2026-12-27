import { Fragment, useMemo } from 'react';
import { breakText, describe, plural } from './match.js';
import { Mark } from './Scoreboard.jsx';
import Summary, { Ai } from './Summary.jsx';
import { overKey, oversOf, surname } from './story.js';

const FILTERS = [['all', 'All'], ['boundaries', '4s, 6s'], ['wickets', 'Wickets']];
const SHOWN = 6; // overs, before "Show earlier overs"

/** Every over, newest first. balls: oldest first. An over opens and closes; the current one is open until the fan closes it. */
export default function Feed({ balls, filter, setFilter, showAll, onShowAll, toggled, onToggle }) {
  const overs = useMemo(() => oversOf(balls, filter), [balls, filter]);
  const current = overKey(balls.at(-1));
  const shown = showAll ? overs : overs.slice(0, SHOWN);

  return (
    <section className="feed" aria-labelledby="feed-title">
      <div className="feed-head">
        <h2 id="feed-title">Every over</h2>
        <div className="filters" role="group" aria-label="Which balls to show">
          {FILTERS.map(([id, name]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{name}</button>)}
        </div>
      </div>
      {overs.length === 0 && <p>Nothing yet. It will appear here as it happens.</p>}
      {shown.map((over, i) => (
        <Fragment key={over.key}>
          {over.last.innings !== shown[i - 1]?.last.innings && <InningsEnd ball={balls.findLast((b) => b.innings === over.last.innings)} />}
          <Over over={over} isOpen={toggled[over.key] ?? (over.key === current || filter !== 'all')} onToggle={onToggle} />
        </Fragment>
      ))}
      {overs.length > shown.length && <button className="quiet" onClick={onShowAll}>Show {plural(overs.length - shown.length, 'earlier over')}</button>}
    </section>
  );
}

/** Above the newest over of an innings that has ended. ball: the last one of the innings. */
function InningsEnd({ ball }) {
  if (!ball.inningsEnd && !ball.result) return null;
  return <div className="break"><p>{breakText(ball)}</p>{ball.summary && <Summary summary={ball.summary} />}</div>;
}

function Over({ over, isOpen, onToggle }) {
  const { key, bowler, last, runs, wickets, balls } = over;
  return (
    <div className="over-row">
      <h3>
        <button aria-expanded={isOpen} data-over={key} onClick={() => onToggle(key, !isOpen)}>
          <b><span className="sr-only">Over </span>{over.over}</b>
          <span className="middle">
            <span className={isOpen ? '' : 'sr-only'}>{surname(bowler)} bowling</span>
            {!isOpen && balls.toReversed().map((ball) => <Mark key={ball.seq} ball={ball} />)}
          </span>
          <span className="sum">{plural(runs, 'run')} <small>{wickets > 0 && `${wickets} out, `}{last.score.runs}/{last.score.wickets}</small></span>
        </button>
      </h3>
      {isOpen && <ol>{balls.map((ball) => <Ball key={ball.seq} ball={ball} />)}</ol>}
    </div>
  );
}

function Ball({ ball }) {
  const { kind, text } = describe(ball);
  const isBig = ['four', 'six', 'wicket'].includes(kind);
  return (
    <li className={`ball ${kind}`}>
      <Mark ball={ball} />
      <div>
        {/* The mark already shows the runs. Say them in words too, for big balls, for screen readers, and until the commentary is here. */}
        <p className={isBig ? 'what' : ball.commentary ? 'sr-only' : ''}>{text}</p>
        {ball.commentary
          ? <p>{ball.commentary} {ball.commentaryBy === 'ai' && <Ai />}</p>
          : <p>{ball.bowler} to {ball.striker}</p>}
      </div>
      <span className="label">{ball.label}</span>
    </li>
  );
}
