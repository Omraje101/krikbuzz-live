// Fan chat: check, limit, moderate, save, then send to everyone watching the match.
import { randomUUID } from 'node:crypto';
import express from 'express';

const MAX_LENGTH = 300;
const LIMIT = 5, WINDOW_MS = 10_000; // 5 messages per 10 seconds for each fan
const HISTORY = 50;

/** Sliding window: remembers when each fan sent their last few messages. Returns 0, or the milliseconds to wait. */
export function createRateLimit({ limit = LIMIT, windowMs = WINDOW_MS, now = Date.now } = {}) {
  const sent = new Map(); // userId -> times, oldest first
  return function waitFor(userId) {
    const t = now();
    for (const [id, times] of sent) if (times.at(-1) <= t - windowMs) sent.delete(id); // forget quiet fans
    const times = (sent.get(userId) ?? []).filter((x) => x > t - windowMs);
    if (times.length >= limit) return times[0] + windowMs - t;
    sent.set(userId, [...times, t]);
    return 0;
  };
}

// Lists what everyone may see. There is no email in it.
const publicMessage = ({ id, userId, name, text, createdAt }) => ({ id, userId, name, text, createdAt });

export function createChat({ store, matches, hub, requireAuth, moderate }) {
  const router = express.Router();
  const waitFor = createRateLimit();
  const findMatch = (req, res, next) => {
    if (!matches.has(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    next();
  };

  router.post('/:id/chat', requireAuth, findMatch, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > MAX_LENGTH) return res.status(400).json({ error: `Write a message of 1 to ${MAX_LENGTH} characters` });

    // Before moderation, so spam can't use up the AI calls. Blocked messages count too.
    const waitSeconds = Math.ceil(waitFor(req.user.id) / 1000);
    if (waitSeconds > 0) {
      res.set('Retry-After', String(waitSeconds));
      return res.status(429).json({ error: `You are sending messages too fast. Try again in ${waitSeconds} second${waitSeconds === 1 ? '' : 's'}` });
    }
    const { allowed, late } = await moderate(text);
    if (!allowed) return res.status(422).json({ error: 'This message was blocked. Please keep the chat friendly' });

    const message = {
      id: randomUUID(), matchId: req.params.id, userId: req.user.id, name: req.user.name, text,
      createdAt: new Date(), // a real date, because MongoDB deletes old messages by this field
    };
    await store.saveMessage(message);
    hub.broadcast(req.params.id, { type: 'chat', matchId: req.params.id, ...publicMessage(message) });
    res.status(201).json({ message: publicMessage(message) });

    // The AI was too slow and the message is already visible. If its late answer is "block", take the message away again.
    if (await late) await remove(message);
  });

  async function remove({ id, matchId }) {
    try {
      await store.deleteMessage(id);
      hub.broadcast(matchId, { type: 'chat-removed', matchId, id });
    } catch (err) {
      console.error('removing a blocked message failed:', err.message);
    }
  }

  router.get('/:id/chat', findMatch, async (req, res) => {
    const messages = await store.lastMessages(req.params.id, HISTORY);
    res.json({ messages: messages.map(publicMessage) });
  });

  return { router };
}
