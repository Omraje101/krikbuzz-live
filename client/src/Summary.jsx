/** What the server puts on the last ball of an innings: { text, highlights, by }. */
export default function Summary({ summary }) {
  return (
    <div className="summary">
      <p>{summary.text} {summary.by === 'ai' && <Ai />}</p>
      <ul>{summary.highlights.map((line) => <li key={line}>{line}</li>)}</ul>
    </div>
  );
}

export const Ai = () => <span className="by" title="Written by AI from the match data, checked by code">AI</span>;
