import { MongoClient } from 'mongodb';

export async function mongoStore(uri, dbName) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const balls = client.db(dbName).collection('balls');
  const users = client.db(dbName).collection('users');
  // The database itself refuses two balls with the same number, even if two servers are running.
  await balls.createIndex({ matchId: 1, seq: 1 }, { unique: true });
  await users.createIndex({ email: 1 }, { unique: true });
  await users.createIndex({ id: 1 }, { unique: true });

  /** true if saved, false if a unique index says it already exists. */
  async function insert(collection, doc) {
    try {
      await collection.insertOne({ ...doc }); // copy: the driver adds _id to what it is given
      return true;
    } catch (err) {
      if (err.code === 11000) return false;
      throw err;
    }
  }

  return {
    insertBall: (ball) => insert(balls, ball),
    ballsSince: (matchId, seq) =>
      balls.find({ matchId, seq: { $gt: seq } }, { projection: { _id: 0 } }).sort({ seq: 1 }).toArray(),
    lastBall: (matchId) =>
      balls.findOne({ matchId }, { projection: { _id: 0 }, sort: { seq: -1 } }),
    deleteLoopsBefore: (matchId, loop) => balls.deleteMany({ matchId, loop: { $lt: loop } }),
    createUser: (user) => insert(users, user),
    userByEmail: (email) => users.findOne({ email }, { projection: { _id: 0 } }),
    userById: (id) => users.findOne({ id }, { projection: { _id: 0 } }),
    close: () => client.close(),
  };
}
