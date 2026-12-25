// Same functions as mongo.js, kept in RAM. For tests and quick local runs only.
export function memoryStore() {
  let balls = [];
  const users = [];
  const predictions = [];
  const messages = [];
  const aiCalls = [];
  const commentary = new Map();
  const summaries = new Map();
  const sameOver = (a, b) => a.matchId === b.matchId && a.loop === b.loop && a.innings === b.innings && a.over === b.over;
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
    async createUser(user) {
      if (users.some((u) => u.email === user.email)) return false;
      users.push(structuredClone(user));
      return true;
    },
    async userByEmail(email) { return users.find((u) => u.email === email) ?? null; },
    async userById(id) { return users.find((u) => u.id === id) ?? null; },
    async ballsForScoring(matchId, loop, innings, over) {
      return balls.filter((b) => b.matchId === matchId && b.loop === loop && b.innings === innings && (b.over === over || b.inningsEnd));
    },
    async createPrediction(p) {
      if (predictions.some((q) => sameOver(q, p) && q.userId === p.userId)) return false;
      predictions.push(structuredClone(p));
      return true;
    },
    async waitingOvers(matchId) {
      const waiting = predictions.filter((p) => p.matchId === matchId && p.status === 'waiting');
      return waiting.filter((p, i) => waiting.findIndex((q) => sameOver(q, p)) === i);
    },
    async settlePredictions(over, result) {
      for (const p of predictions) {
        if (sameOver(p, over) && p.bucket === over.bucket && p.status === 'waiting') Object.assign(p, result);
      }
    },
    async recentPredictions(matchId, userId, limit) {
      return predictions.filter((p) => p.matchId === matchId && p.userId === userId).reverse().slice(0, limit);
    },
    async pointTotals(matchId, userId) {
      const totals = new Map();
      for (const p of predictions) {
        if (p.matchId !== matchId || p.status !== 'scored' || (userId && p.userId !== userId)) continue;
        const t = totals.get(p.userId) ?? { userId: p.userId, name: p.name, points: 0, correct: 0, predictions: 0 };
        t.points += p.points;
        t.correct += p.points === 10 ? 1 : 0;
        t.predictions += 1;
        totals.set(p.userId, t);
      }
      return [...totals.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)).slice(0, 100);
    },
    async saveMessage(message) { messages.push(structuredClone(message)); },
    async deleteMessage(id) {
      const i = messages.findIndex((m) => m.id === id);
      if (i >= 0) messages.splice(i, 1);
    },
    async lastMessages(matchId, limit) { return messages.filter((m) => m.matchId === matchId).slice(-limit); },
    async allCommentary() { return [...commentary.values()]; },
    async saveCommentary(lines) { for (const l of lines) commentary.set(`${l.seed}:${l.index}`, { ...l }); },
    async allSummaries() { return [...summaries.values()]; },
    async saveSummary(s) { summaries.set(`${s.seed}:${s.innings}`, structuredClone(s)); },
    async addCommentary(matchId, seq, line) { Object.assign(balls.find((b) => b.matchId === matchId && b.seq === seq) ?? {}, line); },
    async countAiCall(day, model, call) { aiCalls.push({ day, model, call }); },
    async aiUsage(day) {
      const models = [...new Set(aiCalls.filter((c) => c.day === day).map((c) => c.model))];
      return models.map((model) => {
        const calls = aiCalls.filter((c) => c.day === day && c.model === model).map((c) => c.call);
        return { model, used: calls.length, recent: calls.slice(-15) };
      });
    },
    async close() {},
  };
}
