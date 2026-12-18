import express, { type NextFunction, type Request, type Response } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { AppSetting, User, Workspace } from './models.js';

// ---------------------------------------------------------------------------
// Request context
// ---------------------------------------------------------------------------
// Every authenticated request runs inside this context, so code deep in the
// chat/tool pipeline can find the caller's workspace without threading the id
// through every function. Code that reads it outside a request throws: there
// is no shared "default" workspace any more.

export type AuthContext = {
  userId: string;
  workspaceId: string;
  name: string;
  email: string;
};

const requestContext = new AsyncLocalStorage<AuthContext>();

export function getAuthContext(): AuthContext {
  const ctx = requestContext.getStore();
  if (!ctx) {
    throw new Error('No authenticated user for this request.');
  }
  return ctx;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const TOKEN_TTL = '30d';
let jwtSecret: string | null = null;

/**
 * Loads the key that signs session tokens. Uses JWT_SECRET when it is set;
 * otherwise generates one on first start and keeps it in MongoDB, so no
 * hosting configuration is needed and sessions survive restarts.
 * Call after the database is connected.
 */
export async function initAuthSecret() {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 32) {
    jwtSecret = fromEnv;
    return;
  }

  const generated = crypto.randomBytes(48).toString('hex');
  // $setOnInsert: if two instances start at once, both end up with the same key.
  await AppSetting.updateOne(
    { key: 'jwtSecret' },
    { $setOnInsert: { key: 'jwtSecret', value: generated } },
    { upsert: true }
  );
  const stored = await AppSetting.findOne({ key: 'jwtSecret' }).lean();
  if (!stored?.value) throw new Error('Could not load the session signing key.');
  jwtSecret = stored.value;
  console.log('🔑 Session signing key loaded from the database.');
}

// ---------------------------------------------------------------------------
// Passwords (scrypt, built into Node)
// ---------------------------------------------------------------------------

const scrypt = promisify(crypto.scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEY_LEN = 64;

async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LEN);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password: string, stored: string | undefined | null) {
  if (!stored) return false;
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// A fixed hash so a login for an unknown email takes as long as a real one.
let dummyHash: Promise<string> | null = null;

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

function signToken(userId: string) {
  if (!jwtSecret) throw new Error('Session signing key not loaded yet.');
  return jwt.sign({ sub: userId }, jwtSecret, { expiresIn: TOKEN_TTL, algorithm: 'HS256' });
}

function readBearerToken(req: Request) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dbReady() {
  return mongoose.connection.readyState === 1 && jwtSecret !== null;
}

function publicUser(user: any) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
  };
}

async function createUserWithWorkspace(fields: { email: string; name: string; passwordHash: string }) {
  const userId = uuidv4();
  const workspaceId = `ws_${userId}`;

  await Workspace.create({
    id: workspaceId,
    ownerUserId: userId,
    modules: [],
    tasks: [],
    events: [],
    readNotificationIds: [],
    globalChat: { id: uuidv4(), messages: [] },
  });

  try {
    return await User.create({ id: userId, workspaceId, ...fields });
  } catch (error) {
    await Workspace.deleteOne({ id: workspaceId }).catch(() => undefined);
    throw error;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function cleanName(value: unknown, fallback: string) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  return name || fallback;
}

function isDuplicateKeyError(error: any) {
  return error?.code === 11000;
}

// Simple in-memory limiter for the sign-in endpoints (per IP).
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;

function rateLimit(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }
  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS) {
    res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  }
  return next();
}

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.resetAt < now) attempts.delete(key);
}, WINDOW_MS).unref();

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

/**
 * Rejects the request unless it carries a valid session token for an existing
 * user, then runs the rest of the chain inside that user's request context.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) return res.status(401).json({ error: 'Sign in required.' });
  if (!jwtSecret) return res.status(503).json({ error: 'Server is starting up. Try again shortly.' });

  let userId: string;
  try {
    const payload = jwt.verify(token, jwtSecret as string, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (typeof payload.sub !== 'string') throw new Error('bad subject');
    userId = payload.sub;
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Sign in again.' });
  }

  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });

  try {
    const user = await User.findOne({ id: userId }).lean();
    if (!user) return res.status(401).json({ error: 'Account not found. Sign in again.' });

    const ctx: AuthContext = {
      userId: user.id,
      workspaceId: user.workspaceId,
      name: user.name,
      email: user.email,
    };
    req.auth = ctx;
    requestContext.run(ctx, () => next());
  } catch (error) {
    console.error('Auth lookup failed:', error);
    res.status(500).json({ error: 'Could not verify your session.' });
  }
}

// ---------------------------------------------------------------------------
// Routes: /api/auth/*
// ---------------------------------------------------------------------------

export const authRouter = express.Router();

authRouter.post('/signup', rateLimit, async (req, res) => {
  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });

  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = cleanName(req.body?.name, email.split('@')[0] || 'Student');

  if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (password.length > 128) return res.status(400).json({ error: 'Password must be at most 128 characters.' });

  try {
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    }

    const user = await createUserWithWorkspace({ email, name, passwordHash: await hashPassword(password) });
    res.status(201).json({ token: signToken(user.id), user: publicUser(user) });
  } catch (error) {
    if (isDuplicateKeyError(error)) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    console.error('Signup failed:', error);
    res.status(500).json({ error: 'Could not create the account.' });
  }
});

authRouter.post('/login', rateLimit, async (req, res) => {
  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });

  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' });

  try {
    const user = await User.findOne({ email });
    if (!user) {
      dummyHash ??= hashPassword('not-a-real-password');
      await verifyPassword(password, await dummyHash);
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    user.lastLoginAt = new Date();
    await user.save();
    res.json({ token: signToken(user.id), user: publicUser(user) });
  } catch (error) {
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Could not sign in.' });
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await User.findOne({ id: req.auth!.userId }).lean();
  if (!user) return res.status(401).json({ error: 'Account not found.' });
  res.json({ user: publicUser(user) });
});
