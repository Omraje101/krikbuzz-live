// Sign up, log in, and the checks that protect routes.
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import jwt from 'jsonwebtoken';
import { hasBadWord } from './moderation.js';

const scryptAsync = promisify(scrypt); // async, so hashing does not hold up live balls
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;

// ---- passwords: stored as "salt:hash", never as text ----
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex'); // random, so equal passwords get different hashes
  return `${salt}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(password, salt, 64), Buffer.from(hash, 'hex'));
}

// ---- input checks: return an error message, or null when fine ----
// Checking for real strings also blocks NoSQL injection such as { "email": { "$gt": "" } }.
const cleanEmail = (email) => email.trim().toLowerCase();
function loginProblem({ email, password }) {
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address';
  if (typeof password !== 'string' || password === '' || password.length > 100) return 'Enter your password';
  return null;
}
function signupProblem(body) {
  const problem = loginProblem(body);
  if (problem) return problem;
  if (body.password.length < 8) return 'Password must be at least 8 characters';
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 50) return 'Enter a name of 1 to 50 characters';
  if (hasBadWord(body.name)) return 'Please choose a different name'; // it is shown in chat and on the leaderboard
  return null;
}

const newUser = async ({ email, password, name }, role) => ({
  id: randomUUID(), email: cleanEmail(email), name: name.trim(), role,
  passwordHash: await hashPassword(password), createdAt: Date.now(),
});
// Lists what may leave the server, so the password hash can't slip out.
const publicUser = ({ id, email, name, role }) => ({ id, email, name, role });

/** Creates the one admin at startup. Never changes an account that already exists. */
export async function ensureAdmin(store, { email, password }) {
  const problem = signupProblem({ email, password, name: 'Admin' });
  if (problem) throw new Error(`ADMIN_EMAIL or ADMIN_PASSWORD: ${problem}`);
  // Look first: hashing the password is slow work, and after the first start the admin already exists.
  let user = await store.userByEmail(cleanEmail(email));
  if (!user) {
    if (await store.createUser(await newUser({ email, password, name: 'Admin' }, 'admin'))) return;
    user = await store.userByEmail(cleanEmail(email)); // someone else made it a moment ago
  }
  if (user.role !== 'admin') console.error('ADMIN_EMAIL already belongs to a fan account, so there is no admin');
}

export function createAuth({ store, jwtSecret }) {
  const failures = new Map(); // "ip email" -> { count, until }
  const dummyHash = hashPassword('nobody has this password');
  const session = (user) => ({
    token: jwt.sign({}, jwtSecret, { subject: user.id, expiresIn: '7d', algorithm: 'HS256' }),
    user: publicUser(user),
  });

  const router = express.Router();

  router.post('/signup', async (req, res) => {
    const body = req.body ?? {};
    const problem = signupProblem(body);
    if (problem) return res.status(400).json({ error: problem });
    const user = await newUser(body, 'fan'); // always a fan, whatever body.role says
    if (!(await store.createUser(user))) return res.status(409).json({ error: 'This email is already used' });
    res.status(201).json(session(user));
  });

  router.post('/login', async (req, res) => {
    const body = req.body ?? {};
    const problem = loginProblem(body);
    if (problem) return res.status(400).json({ error: problem });
    const email = cleanEmail(body.email);

    const now = Date.now();
    for (const [k, f] of failures) if (f.until <= now) failures.delete(k);
    const key = `${req.ip} ${email}`;
    const failed = failures.get(key) ?? { count: 0, until: now + WINDOW_MS };
    if (failed.count >= MAX_FAILURES) return res.status(429).json({ error: 'Too many failed logins. Try again in 15 minutes' });
    failed.count++; // counted before the slow check, so many guesses at once can't slip past
    failures.set(key, failed);

    const user = await store.userByEmail(email);
    // Check a password even when there is no such user, so timing does not reveal which emails exist.
    const ok = await verifyPassword(body.password, user?.passwordHash ?? await dummyHash);
    if (!user || !ok) return res.status(401).json({ error: 'Wrong email or password' });
    failures.delete(key);
    res.json(session(user));
  });

  /** Puts the fan in req.user if there is a valid login. Without one the request simply goes on. */
  async function findUser(req, res, next) {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    let id;
    try {
      if (scheme.toLowerCase() === 'bearer') id = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }).sub;
    } catch { /* bad or expired token: id stays empty */ }
    // The role comes from the database, so a role change works at once, not when the token expires.
    const user = id ? await store.userById(id) : null;
    if (user) req.user = publicUser(user);
    next();
  }

  const requireAuth = [findUser, (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in' });
    next();
  }];

  // Use after requireAuth.
  function requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only an admin can do this' });
    next();
  }

  return { router, findUser, requireAuth, requireAdmin };
}
