import express, { type NextFunction, type Request, type Response } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { promises as dns } from 'node:dns';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { appUrl, passwordResetAvailable, sendPasswordResetEmail } from './mailer.js';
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

function signToken(user: { id: string; sessionVersion?: number | null }) {
  if (!jwtSecret) throw new Error('Session signing key not loaded yet.');
  return jwt.sign({ sub: user.id, sv: user.sessionVersion ?? 0 }, jwtSecret, {
    expiresIn: TOKEN_TTL,
    algorithm: 'HS256',
  });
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

// local@domain.tld: no spaces, one @, a dot in the domain, a 2+ letter TLD.
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/i;

function normalizeEmail(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isWellFormedEmail(email: string) {
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return false;
  const local = email.split('@')[0];
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..');
}

const DNS_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms)),
  ]);
}

/**
 * Checks that the email's domain exists and accepts mail (has MX records, or
 * at least an address record). Catches typos like "gmial.com". If DNS itself
 * is unreachable, the address is allowed rather than blocking sign-up.
 */
async function emailDomainAcceptsMail(email: string) {
  const domain = email.split('@')[1];
  const missing = (error: any) => ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(error?.code);

  try {
    const records = await withTimeout(dns.resolveMx(domain), DNS_TIMEOUT_MS);
    if (records.length > 0) {
      // A "null MX" (exchange "." or "") means the domain explicitly accepts no mail.
      return records.some((r) => r.exchange && r.exchange !== '.');
    }
  } catch (error: any) {
    if (!missing(error)) return true; // DNS trouble on our side: don't block the person.
  }

  // No MX answer. Some networks block MX queries, and mail may fall back to the
  // domain's own address (RFC 5321), so only reject a domain that doesn't
  // resolve at all.
  const lookups = await Promise.allSettled([
    withTimeout(dns.resolve4(domain), DNS_TIMEOUT_MS),
    withTimeout(dns.resolve6(domain), DNS_TIMEOUT_MS),
  ]);
  if (lookups.some((r) => r.status === 'fulfilled' && r.value.length > 0)) return true;
  return !lookups.every((r) => r.status === 'rejected' && missing(r.reason));
}

/** "john.smith99@x.com" -> "John". Used as the display name. */
function nameFromEmail(email: string) {
  const local = email.split('@')[0] || '';
  const first = local.split(/[^a-zA-Z]+/).find((part) => part.length > 0) || '';
  if (!first) return 'Student';
  return (first[0].toUpperCase() + first.slice(1).toLowerCase()).slice(0, 40);
}

function passwordProblem(password: string) {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 128) return 'Password must be at most 128 characters.';
  return null;
}

const RESET_TTL_MS = 60 * 60 * 1000;

function hashResetToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isDuplicateKeyError(error: any) {
  return error?.code === 11000;
}

// Simple in-memory limiters (per IP, and per email for reset emails).
const WINDOW_MS = 15 * 60 * 1000;
const limiterBuckets: Map<string, { count: number; resetAt: number }>[] = [];

function createLimiter(max: number, windowMs = WINDOW_MS) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  limiterBuckets.push(buckets);
  /** Records one hit for `key`; returns seconds to wait if over the limit, else 0. */
  return (key: string) => {
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return 0;
    }
    entry.count += 1;
    return entry.count > max ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  };
}

function ipLimit(max: number) {
  const hit = createLimiter(max);
  return (req: Request, res: Response, next: NextFunction) => {
    const wait = hit(req.ip || 'unknown');
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    }
    return next();
  };
}

const rateLimit = ipLimit(20);
const resetRequestLimit = ipLimit(5);
const resetEmailPerAddress = createLimiter(3, 60 * 60 * 1000);

setInterval(() => {
  const now = Date.now();
  for (const buckets of limiterBuckets) {
    for (const [key, entry] of buckets) if (entry.resetAt < now) buckets.delete(key);
  }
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
  let tokenSessionVersion: number;
  try {
    const payload = jwt.verify(token, jwtSecret as string, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (typeof payload.sub !== 'string') throw new Error('bad subject');
    userId = payload.sub;
    tokenSessionVersion = typeof payload.sv === 'number' ? payload.sv : 0;
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Sign in again.' });
  }

  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });

  try {
    const user = await User.findOne({ id: userId }).lean();
    if (!user) return res.status(401).json({ error: 'Account not found. Sign in again.' });
    if ((user.sessionVersion ?? 0) !== tokenSessionVersion) {
      return res.status(401).json({ error: 'Your password was changed. Sign in again.' });
    }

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

  if (!isWellFormedEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem });

  try {
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    }

    if (!(await emailDomainAcceptsMail(email))) {
      return res.status(400).json({
        error: `"${email.split('@')[1]}" can't receive email. Check the address for typos.`,
      });
    }

    const user = await createUserWithWorkspace({
      email,
      name: nameFromEmail(email),
      passwordHash: await hashPassword(password),
    });
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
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
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Could not sign in.' });
  }
});

/**
 * Emails a one-hour reset link. Always answers the same way whether or not the
 * account exists, so it can't be used to find out who has an account.
 */
authRouter.post('/forgot-password', resetRequestLimit, async (req, res) => {
  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
  if (!passwordResetAvailable()) {
    return res.status(503).json({ error: "Password reset emails aren't set up on this server yet." });
  }

  const email = normalizeEmail(req.body?.email);
  if (!isWellFormedEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });

  const done = () => res.json({ ok: true });

  try {
    if (resetEmailPerAddress(email) > 0) return done();

    const user = await User.findOne({ email });
    if (!user) return done();

    const token = crypto.randomBytes(32).toString('base64url');
    user.passwordResetTokenHash = hashResetToken(token);
    user.passwordResetExpiresAt = new Date(Date.now() + RESET_TTL_MS);
    await user.save();

    const link = `${appUrl()}/#reset-password=${token}`;
    // Not awaited: answering after the send would reveal that the account exists.
    sendPasswordResetEmail(user.email, link).catch((error) => {
      console.error('Could not send the password reset email:', error?.message || error);
    });
    return done();
  } catch (error) {
    console.error('Forgot password failed:', error);
    res.status(500).json({ error: 'Could not start the password reset.' });
  }
});

/** Sets a new password from an emailed link, signs out other sessions, and signs in. */
authRouter.post('/reset-password', rateLimit, async (req, res) => {
  if (!dbReady()) return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });

  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!token || token.length > 200) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  }
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem });

  try {
    const user = await User.findOne({
      passwordResetTokenHash: hashResetToken(token),
      passwordResetExpiresAt: { $gt: new Date() },
    });
    if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });

    user.passwordHash = await hashPassword(password);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    user.lastLoginAt = new Date();
    await user.save();

    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Reset password failed:', error);
    res.status(500).json({ error: 'Could not reset the password.' });
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await User.findOne({ id: req.auth!.userId }).lean();
  if (!user) return res.status(401).json({ error: 'Account not found.' });
  res.json({ user: publicUser(user) });
});

/** Updates the display name. */
authRouter.patch('/me', requireAuth, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
  if (!name) return res.status(400).json({ error: 'Enter a name.' });
  try {
    const user = await User.findOneAndUpdate({ id: req.auth!.userId }, { name }, { new: true }).lean();
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    res.json({ user: publicUser(user) });
  } catch (error) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Could not update your name.' });
  }
});

/** Changes the password; signs out other sessions and returns a fresh token for this one. */
authRouter.post('/change-password', rateLimit, requireAuth, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json({ error: problem });

  try {
    const user = await User.findOne({ id: req.auth!.userId });
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: 'Your current password is incorrect.' });
    }
    user.passwordHash = await hashPassword(newPassword);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save();
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Change password failed:', error);
    res.status(500).json({ error: 'Could not change the password.' });
  }
});
