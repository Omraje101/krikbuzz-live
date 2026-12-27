import { useEffect, useMemo, useRef, useState } from 'react';
import { Crease, ThisOver } from './Scoreboard.jsx';
import Moments from './Moments.jsx';
import Feed from './Feed.jsx';
import { momentsOf, overKey } from './story.js';

/** The Live view. balls: this match, oldest first, at least one. onBatter: see Crease. children: the race chart. */
export default function Live({ balls, onBatter, children }) {
  const [filter, setFilter] = useState('all');
  const [showAll, setShowAll] = useState(false); // also the overs before the last six
  const [toggled, setToggled] = useState({});    // the overs the fan opened (true) or closed (false) by hand
  const [target, setTarget] = useState(null);    // { key }: the over of a big moment that was tapped
  const feed = useRef(null);
  const moments = useMemo(() => momentsOf(balls), [balls]);
  const latest = balls.at(-1);

  function goToOver(ball) {
    const key = overKey(ball);
    setFilter('all');
    setShowAll(true);
    setToggled({ ...toggled, [key]: true });
    setTarget({ key }); // a new object every time, so the same moment can be tapped again
  }
  // Runs after the over is on the page.
  useEffect(() => {
    if (!target) return;
    const button = feed.current.querySelector(`[data-over="${target.key}"]`);
    button.scrollIntoView();
    button.focus({ preventScroll: true });
  }, [target]);

  return (
    <>
      <Crease ball={latest} onBatter={onBatter} />
      <ThisOver balls={balls} />
      <Moments moments={moments} onPick={goToOver} />
      {children}
      <div ref={feed}>
        <Feed {...{ balls, filter, setFilter, showAll, toggled }} onShowAll={() => setShowAll(true)}
          onToggle={(key, isOpen) => setToggled({ ...toggled, [key]: isOpen })} />
      </div>
    </>
  );
}
