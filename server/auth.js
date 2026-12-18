// Single-admin auth: argon2id password, SQLite-backed session, CSRF token per session.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import session from 'express-session';
import makeSqliteStore from 'better-sqlite3-session-store';
import argon2 from 'argon2';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { parse, httpError } from './validate.js';

const SqliteStoreBase = makeSqliteStore(session);
// The library's expiry sweep timer would keep the process (and tests) alive; unref it.
class SqliteStore extends SqliteStoreBase {
  startInterval() { this.timer = setInterval(() => this.clearExpiredSessions(), this.expired.intervalMs); this.timer.unref(); }
}

export const HASH_OPTIONS = { type: argon2.argon2id };
export const MIN_PASSWORD = 12;
const FAIL_DELAY_MS = 400;
const SESSION_DAYS = 7;

export function hashPassword(password) { return argon2.hash(password, HASH_OPTIONS); }

// Creates or replaces the single admin row.
export async function setAdmin(db, email, password) {
  const e = z.email().parse(String(email).trim().toLowerCase());
  if (String(password).length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
  const hash = await hashPassword(password);
  db.prepare(`INSERT INTO admin (id, email, password_hash) VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email, password_hash = excluded.password_hash`).run(e, hash);
  // Sign out every existing session when the credentials change.
  const hasSessions = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get();
  if (hasSessions) db.prepare('DELETE FROM sessions').run();
  return e;
}

export function sessionMiddleware(config, db) {
  let secret = config.sessionSecret;
  if (!secret) {
    if (config.env === 'test') secret = 'test-secret-'.padEnd(40, 'x');
    else { secret = randomBytes(48).toString('base64url'); console.warn('SESSION_SECRET is not set: using a random one, so sign-ins end when the server restarts.'); }
  }
  return session({
    name: 'pf.sid',
    secret,
    store: new SqliteStore({ client: db, expired: { clear: true, intervalMs: 15 * 60 * 1000 } }),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: config.isProd, sameSite: 'lax', maxAge: SESSION_DAYS * 864e5, path: '/' }
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const newToken = () => randomBytes(32).toString('base64url');
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function requireAdmin(req, res, next) {
  if (req.session && req.session.adminId === 1) return next();
  next(httpError(401, 'Sign in to the Studio first.'));
}

// Every state-changing admin request must echo the session's token in X-CSRF-Token.
export function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const sent = req.get('x-csrf-token');
  if (sent && req.session && req.session.csrf && safeEqual(sent, req.session.csrf)) return next();
  next(httpError(403, 'Your session has expired or the request was not trusted. Reload the page and try again.'));
}

const loginBody = z.object({ email: z.string().trim().max(200), password: z.string().min(1).max(500) }).strict();

export function authRoutes(db) {
  const r = Router();
  const getAdmin = db.prepare('SELECT id, email, password_hash FROM admin WHERE id = 1');
  let dummy; // verify against something even when no admin exists, so timing does not reveal it
  const dummyHash = async () => (dummy ??= await hashPassword(newToken()));

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res) => res.status(429).json({ error: 'Too many sign-in attempts. Wait 15 minutes and try again.' })
  });

  r.post('/login', limiter, async (req, res, next) => {
    try {
      const started = Date.now();
      const { email, password } = parse(loginBody, req.body ?? {});
      const admin = getAdmin.get();
      const ok = await argon2.verify(admin ? admin.password_hash : await dummyHash(), password).catch(() => false);
      if (!admin || !ok || admin.email !== email.toLowerCase()) {
        await sleep(Math.max(0, FAIL_DELAY_MS - (Date.now() - started)));
        throw httpError(401, 'Email or password is incorrect.');
      }
      await new Promise((resolve, reject) => req.session.regenerate(e => (e ? reject(e) : resolve())));
      req.session.adminId = 1;
      req.session.csrf = newToken();
      await new Promise((resolve, reject) => req.session.save(e => (e ? reject(e) : resolve())));
      res.json({ authenticated: true, email: admin.email, csrfToken: req.session.csrf });
    } catch (e) { next(e); }
  });

  r.get('/me', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const admin = req.session && req.session.adminId === 1 ? getAdmin.get() : null;
    if (!admin) return res.json({ authenticated: false });
    if (!req.session.csrf) req.session.csrf = newToken();
    res.json({ authenticated: true, email: admin.email, csrfToken: req.session.csrf });
  });

  r.post('/logout', requireAdmin, csrf, (req, res, next) => {
    req.session.destroy(e => {
      if (e) return next(e);
      res.clearCookie('pf.sid', { path: '/' });
      res.status(204).end();
    });
  });

  return r;
}
