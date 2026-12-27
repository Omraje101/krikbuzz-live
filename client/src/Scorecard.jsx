import Summary from './Summary.jsx';

function howOut({ out, bowler }) {
  if (!out) return 'not out';
  return bowler ? `${out}, bowler ${bowler}` : out;
}

/**
 * saved: { card, savedAt }, from GET /scorecard and then kept up to date ball by ball. null while loading.
 * offline: there is no connection, so a missing card can't be loaded. age: a sentence about how old the card is, or null while it is live. children: the race chart, only when nothing else can be shown.
 * onBatter({ innings, name }): show the card of one batter.
 */
export default function Scorecard({ saved, age, error, retry, offline, onBatter, children }) {
  const card = saved?.card;
  // The innings that is being played comes first, so nobody has to scroll for it.
  const played = card?.innings.filter((i) => i.batters.length > 0).reverse() ?? [];
  const toCome = card?.innings.filter((i) => i.batters.length === 0) ?? [];

  return (
    <section className="scorecard" aria-labelledby="card-title">
      <h2 id="card-title" className="sr-only">Scorecard</h2>
      {error && <div className="error" role="alert"><p>{error}</p><button onClick={retry}>Try again</button></div>}
      {card && age && <p className="age">{age}</p>}
      {!card && !error && <p>{offline ? 'You are offline, and no scorecard is saved on this device yet. Open this page once with internet.' : 'Loading the scorecard...'}</p>}
      {card?.result && <p><strong>{card.result}</strong></p>}
      {children}
      {card && played.length === 0 && <p>No balls bowled yet. The scorecard fills in with the first ball.</p>}
      {played.map((innings) => (
        <Innings key={innings.number} innings={innings} over={Boolean(card.result) || innings !== played[0]} onBatter={onBatter} />
      ))}
      {played.length > 0 && toCome.map(({ number, team, yetToBat }) => (
        <p key={number} className="to-come"><strong>{team}</strong> have not batted yet: {yetToBat.join(', ')}</p>
      ))}
    </section>
  );
}

/** over: this innings has ended, so whoever is left will not bat. */
function Innings({ innings, over, onBatter }) {
  const { number, batting, team, runs, wickets, overs, runRate, batters, yetToBat, extras, fallOfWickets, bowlers, summary } = innings;
  const best = Math.max(...batters.map((b) => b.runs));
  return (
    <>
      <div className={`innings ${batting.toLowerCase()}`}>
        <div><h3>{team}</h3><p>{overs} overs, {runRate.toFixed(2)} an over</p></div>
        <strong>{runs}/{wickets}</strong>
      </div>
      {summary && <Summary summary={summary} />}
      <table className="figures" aria-label={`${team} batting`}>
        <thead>
          <tr><th scope="col">Batter</th><Th>Runs</Th><Th>Balls</Th><Th full="Fours">4s</Th><Th full="Sixes">6s</Th></tr>
        </thead>
        <tbody>
          {batters.map((b) => (
            <tr key={b.name} className={b.runs === best && best > 0 ? 'best' : ''}>
              <th scope="row"><button onClick={() => onBatter({ innings: number, name: b.name })}>{b.name}<span className="how">{howOut(b)}</span></button></th>
              <td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="more">
        <dt>Extras</dt>
        <dd>{extras.total} (wides {extras.wides}, no-balls {extras.noBalls}, byes {extras.byes}, leg byes {extras.legByes})</dd>
        {yetToBat.length > 0 && <><dt>{over ? 'Did not bat' : 'Yet to bat'}</dt><dd>{yetToBat.join(', ')}</dd></>}
        <dt>Fall of wickets</dt>
        <dd>{fallOfWickets.length === 0 ? 'None' : fallOfWickets.map((w) => `${w.runs}/${w.wicket} ${w.player} (${w.over})`).join(', ')}</dd>
      </dl>
      <table className="figures" aria-label={`Bowling against ${team}`}>
        <thead>
          <tr><th scope="col">Bowler</th><Th>Overs</Th><Th>Runs</Th><Th full="Wickets">Wkts</Th><Th full="Economy">Econ</Th></tr>
        </thead>
        <tbody>
          {bowlers.map((b) => (
            <tr key={b.name}><th scope="row">{b.name}</th><td>{b.overs}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td><td>{b.economy === null ? '-' : b.economy.toFixed(2)}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** full: the whole word for screen readers, if it is short on screen. */
const Th = ({ full, children }) => <th scope="col">{full ? <abbr title={full} aria-label={full}>{children}</abbr> : children}</th>;
