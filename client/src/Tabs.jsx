import { useEffect, useState } from 'react';

const WIDE = '(min-width: 64rem)'; // the same width as in styles.css

/** true on a screen with room for two columns. There only Live and Scorecard share a place; the rest is always visible. */
export function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

/** tabs: [id, name] pairs. Tab goes to the selected one, the arrow keys move between them. */
export function Tabs({ tabs, selected, select }) {
  function onKeyDown(event) {
    const at = tabs.findIndex(([id]) => id === selected);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const [id] = tabs[(to + tabs.length) % tabs.length];
    select(id);
    document.getElementById(`tab-${id}`).focus();
  }
  return (
    <div className="tabs" role="tablist" aria-label="Match views" onKeyDown={onKeyDown}>
      {tabs.map(([id, name]) => (
        <button key={id} id={`tab-${id}`} role="tab" aria-selected={id === selected} aria-controls={`panel-${id}`}
          tabIndex={id === selected ? 0 : -1} onClick={() => select(id)}>{name}</button>
      ))}
    </div>
  );
}

/**
 * One view. A view that is not selected is hidden, not removed, so typed text and chat stay as they were.
 * tabbed: false for a view that is always visible, on a wide screen.
 */
export function Panel({ id, tabbed, selected, children }) {
  if (!tabbed) return <div id={`panel-${id}`}>{children}</div>;
  return <div id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} hidden={id !== selected}>{children}</div>;
}
