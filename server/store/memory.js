// Same functions as mongo.js, kept in RAM. For tests and quick local runs only.
export function memoryStore() {
  let balls = [];
  return {
    async insertBall(ball) {
      if (balls.some((b) => b.matchId === ball.matchId && b.seq === ball.seq)) return false;
      balls.push(structuredClone(ball));
      return true;
    },
    async ballsSince(matchId, seq) {
      return balls.filter((b) => b.matchId === matchId && b.seq > seq).sort((a, b) => a.seq - b.seq);
    },
    async lastBall(matchId) {
      return balls.filter((b) => b.matchId === matchId).sort((a, b) => b.seq - a.seq)[0] ?? null;
    },
    async deleteLoopsBefore(matchId, loop) {
      balls = balls.filter((b) => b.matchId !== matchId || b.loop >= loop);
    },
    async close() {},
  };
}
