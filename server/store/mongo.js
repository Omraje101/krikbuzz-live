import { MongoClient } from 'mongodb';

export async function mongoStore(uri, dbName = 'krikbuzz') {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const balls = client.db(dbName).collection('balls');
  // The database itself refuses two balls with the same number, even if two servers are running.
  await balls.createIndex({ matchId: 1, seq: 1 }, { unique: true });

  return {
    /** true if saved, false if that seq already exists. */
    async insertBall(ball) {
      try {
        await balls.insertOne({ ...ball }); // copy: the driver adds _id to what it is given
        return true;
      } catch (err) {
        if (err.code === 11000) return false;
        throw err;
      }
    },
    ballsSince: (matchId, seq) =>
      balls.find({ matchId, seq: { $gt: seq } }, { projection: { _id: 0 } }).sort({ seq: 1 }).toArray(),
    lastBall: (matchId) =>
      balls.findOne({ matchId }, { projection: { _id: 0 }, sort: { seq: -1 } }),
    deleteLoopsBefore: (matchId, loop) => balls.deleteMany({ matchId, loop: { $lt: loop } }),
    close: () => client.close(),
  };
}
