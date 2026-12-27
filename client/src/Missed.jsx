import { plural } from './match.js';

/** After a reconnect. missed: from missedOf in story.js, or null if there is nothing to say. */
export default function Missed({ missed, onSee, onClose }) {
  return (
    // The region is always on the page, because screen readers only notice changes inside an existing one.
    <div className="toast" role="status">
      {missed && (
        <>
          <p><strong>You missed {plural(missed.balls, 'ball')}. You are caught up.</strong></p>
          <p>{plural(missed.runs, 'run')}, {plural(missed.wickets, 'wicket')}, {missed.boundaries} {missed.boundaries === 1 ? 'boundary' : 'boundaries'}.</p>
          <div className="actions">
            <button onClick={onSee}>See what happened</button>
            <button className="quiet" onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </div>
  );
}
