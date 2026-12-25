import { MongoClient } from 'mongodb';

// Without these limits the driver waits forever on a connection that has silently died,
// and one such wait would stop the server from starting, or the match from going on.
const LIMITS = {
  serverSelectionTimeoutMS: 8000, // finding the database
  connectTimeoutMS: 10_000,       // opening a connection
  socketTimeoutMS: 10_000,        // waiting for the answer to one command
  waitQueueTimeoutMS: 10_000,     // waiting for a free connection
};

/** step(name, work) runs one part of the startup. index.js passes one that times it and stops it if it hangs. */
export async function mongoStore(uri, dbName, step = (name, work) => work()) {
  // Opening an encrypted connection is slow work for a small server. So open ten at the start and stay at ten,
  // instead of the default of up to 100 whenever many fans arrive together.
  const client = new MongoClient(uri, { ...LIMITS, minPoolSize: 10, maxPoolSize: 10 });
  // Balls are saved on their own connection, so a save never queues behind fans' requests.
  const ballClient = new MongoClient(uri, { ...LIMITS, minPoolSize: 1, maxPoolSize: 1 });
  await step('connect to MongoDB', () => Promise.all([client.connect(), ballClient.connect()]));
  const ballWrites = ballClient.db(dbName).collection('balls');
  const balls = client.db(dbName).collection('balls');
  const users = client.db(dbName).collection('users');
  const predictions = client.db(dbName).collection('predictions');
  const messages = client.db(dbName).collection('messages');
  const commentary = client.db(dbName).collection('commentary');
  const summaries = client.db(dbName).collection('summaries');
  const aiUsage = client.db(dbName).collection('ai_usage'); // one small document per model per day
  await step('MongoDB indexes', createIndexes);

  async function createIndexes() {
    // The database itself refuses two balls with the same number, even if two servers are running.
    await balls.createIndex({ matchId: 1, seq: 1 }, { unique: true });
    await users.createIndex({ email: 1 }, { unique: true });
    await users.createIndex({ id: 1 }, { unique: true });

    // One prediction per fan per over, even if the same request arrives twice at the same moment.
    await predictions.createIndex({ matchId: 1, loop: 1, innings: 1, over: 1, userId: 1 }, { unique: true });
    await predictions.createIndex({ matchId: 1, status: 1 }); // for scoring and totals
    await predictions.createIndex({ matchId: 1, userId: 1 }); // for one fan's own list

    await messages.createIndex({ matchId: 1, createdAt: -1 });
    // MongoDB deletes messages by itself when they are 7 days old, so free storage does not fill up.
    await messages.createIndex({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });
  }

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
    insertBall: (ball) => insert(ballWrites, ball),
    ballsSince: (matchId, seq) =>
      balls.find({ matchId, seq: { $gt: seq } }, { projection: { _id: 0 } }).sort({ seq: 1 }).toArray(),
    lastBall: (matchId) =>
      balls.findOne({ matchId }, { projection: { _id: 0 }, sort: { seq: -1 } }),
    deleteLoopsBefore: (matchId, loop) => balls.deleteMany({ matchId, loop: { $lt: loop } }),
    createUser: (user) => insert(users, user),
    userByEmail: (email) => users.findOne({ email }, { projection: { _id: 0 } }),
    userById: (id) => users.findOne({ id }, { projection: { _id: 0 } }),

    /** The balls of one over, plus the ball that ended the innings, if any. */
    ballsForScoring: (matchId, loop, innings, over) =>
      balls.find({ matchId, loop, innings, $or: [{ over }, { inningsEnd: true }] }, { projection: { _id: 0 } }).toArray(),
    createPrediction: (prediction) => insert(predictions, prediction),
    /** The overs that still have unscored predictions. */
    async waitingOvers(matchId) {
      const groups = await predictions.aggregate([
        { $match: { matchId, status: 'waiting' } },
        { $group: { _id: { loop: '$loop', innings: '$innings', over: '$over' } } },
      ]).toArray();
      return groups.map((g) => g._id);
    },
    /** over: { matchId, loop, innings, over, bucket }. Only touches predictions that are still waiting. */
    settlePredictions: (over, result) => predictions.updateMany({ ...over, status: 'waiting' }, { $set: result }),
    recentPredictions: (matchId, userId, limit) =>
      predictions.find({ matchId, userId }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray(),
    /** Best 100 fans, or only one fan when userId is given. */
    pointTotals: (matchId, userId) =>
      predictions.aggregate([
        { $match: { matchId, status: 'scored', ...(userId && { userId }) } },
        { $group: {
          _id: '$userId', name: { $first: '$name' }, points: { $sum: '$points' },
          correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } }, predictions: { $sum: 1 },
        } },
        { $sort: { points: -1, name: 1 } },
        { $limit: 100 },
        { $project: { _id: 0, userId: '$_id', name: 1, points: 1, correct: 1, predictions: 1 } },
      ]).toArray(),

    saveMessage: (message) => messages.insertOne({ ...message }),
    deleteMessage: (id) => messages.deleteOne({ id }), // a rare event on a small collection, so no index of its own
    /** The newest messages, returned oldest first. */
    async lastMessages(matchId, limit) {
      const newest = await messages.find({ matchId }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray();
      return newest.reverse();
    },

    allCommentary: () => commentary.find({}, { projection: { _id: 0 } }).toArray(),
    /** seed + index is the _id, which is always unique, so a ball can never have two lines. */
    saveCommentary: (lines) => commentary.bulkWrite(lines.map((line) => ({
      replaceOne: { filter: { _id: `${line.seed}:${line.index}` }, replacement: line, upsert: true },
    }))),
    allSummaries: () => summaries.find({}, { projection: { _id: 0 } }).toArray(),
    saveSummary: (s) => summaries.replaceOne({ _id: `${s.seed}:${s.innings}` }, s, { upsert: true }),
    /** Adds a late line to a ball that was already saved. line: { commentary, commentaryBy } */
    addCommentary: (matchId, seq, line) => balls.updateOne({ matchId, seq }, { $set: line }),

    // $inc and $push are done by the database itself, so two servers running during a deploy both count.
    countAiCall: (day, model, call) => aiUsage.updateOne(
      { _id: `${day} ${model}` },
      { $set: { day, model }, $inc: { used: 1 }, $push: { recent: { $each: [call], $slice: -15 } } },
      { upsert: true },
    ),
    aiUsage: (day) => aiUsage.find({ day }, { projection: { _id: 0 } }).toArray(),
    close: () => Promise.all([client.close(), ballClient.close()]),
  };
}
