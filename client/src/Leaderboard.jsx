const SHOWN = 10;

/** board: null while loading, then a list of rows, best first. */
export default function Leaderboard({ board, error, retry, userId }) {
  // The first ten, plus my own row if I am further down.
  const rows = board?.filter((row, i) => i < SHOWN || row.userId === userId) ?? [];

  return (
    <section className="panel" aria-labelledby="board-title">
      <h2 id="board-title">Leaderboard</h2>
      {error && <div className="error" role="alert"><p>{error}</p><button onClick={retry}>Try again</button></div>}
      {!board && !error && <p>Loading the leaderboard...</p>}
      {board?.length === 0 && <p>No points yet. They appear after the first predicted over.</p>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Correct</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.userId} className={row.userId === userId ? 'me' : ''}>
                <td>{row.rank}</td>
                <th scope="row">{row.name}{row.userId === userId && ' (you)'}</th>
                <td>{row.correct} of {row.predictions}</td>
                <td>{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
