/**
 * Accounts and sessions. The browser holds a random token in an HttpOnly cookie,
 * which page scripts cannot read. SameSite=Lax keeps it off cross-site POST, PUT
 * and DELETE requests, so other sites cannot act for a signed-in user.
 */
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import type { Pool } from './db.js';
import { withTransaction } from './db.js';
import { AppError } from './errors.js';

export type Role = 'BUYER' | 'ADMIN';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

const COOKIE = 'session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW = '15 minutes';

export class Auth {
  private readonly cookie: CookieOptions;

  constructor(
    private readonly pool: Pool,
    /** Must be true on HTTPS. Browsers may drop Secure cookies on plain HTTP. */
    secureCookies: boolean,
  ) {
    this.cookie = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/api' };
  }

  async register(input: { email: string; name: string; password: string }): Promise<User> {
    const { rows } = await this.pool.query<User>(
      `INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, email, name, role`,
      [randomUUID(), input.email, input.name, await hashPassword(input.password)],
    );
    if (!rows[0]) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Sign in instead.');
    }
    return rows[0];
  }

  async login(email: string, password: string): Promise<User> {
    // Record the attempt before checking it, so parallel guesses are all counted.
    await this.pool.query('INSERT INTO login_attempts (email) VALUES ($1)', [email]);
    const recent = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM login_attempts
        WHERE email = $1 AND attempted_at > now() - $2::interval`,
      [email, ATTEMPT_WINDOW],
    );
    if (recent.rows[0]!.n > MAX_ATTEMPTS) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many sign-in attempts. Try again in 15 minutes.');
    }

    const { rows } = await this.pool.query<User & { hash: string }>(
      'SELECT id, email, name, role, password_hash AS hash FROM users WHERE email = $1',
      [email],
    );
    // Do the same work for an unknown email, so timing does not reveal who has an account.
    const valid = await verifyPassword(password, rows[0]?.hash ?? (await UNKNOWN_USER_HASH));
    if (!rows[0] || !valid) {
      throw new AppError(401, 'WRONG_CREDENTIALS', 'Wrong email or password.');
    }
    await this.pool.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    const { hash: _, ...user } = rows[0];
    return user;
  }

  async startSession(res: Response, userId: string): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_MS);
    await this.pool.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [hashToken(token), userId, expires],
    );
    res.cookie(COOKIE, token, { ...this.cookie, expires });
  }

  async endSession(req: Request, res: Response): Promise<void> {
    const token = readToken(req);
    if (token) await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    res.clearCookie(COOKIE, this.cookie);
  }

  async currentUser(req: Request): Promise<User | null> {
    const token = readToken(req);
    if (!token) return null;
    const { rows } = await this.pool.query<User>(
      `SELECT u.id, u.email, u.name, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [hashToken(token)],
    );
    return rows[0] ?? null;
  }

  async requireUser(req: Request): Promise<User> {
    const user = await this.currentUser(req);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in to continue.');
    return user;
  }

  async requireAdmin(req: Request): Promise<User> {
    const user = await this.requireUser(req);
    if (user.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'This account does not have admin access.');
    }
    return user;
  }

  /**
   * Makes the configured admin account match its settings. A changed password also
   * ends that account's sessions, as does taking over an email a buyer registered.
   */
  async ensureAdmin(rawEmail: string, password: string): Promise<void> {
    const email = rawEmail.trim().toLowerCase();
    await withTransaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(727003)'); // servers may start together
      const { rows } = await client.query<{ role: Role; hash: string }>(
        'SELECT role, password_hash AS hash FROM users WHERE email = $1',
        [email],
      );
      if (rows[0]?.role === 'ADMIN' && (await verifyPassword(password, rows[0].hash))) return;
      const saved = await client.query<{ id: string }>(
        `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, 'Admin', $3, 'ADMIN')
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'ADMIN'
         RETURNING id`,
        [randomUUID(), email, await hashPassword(password)],
      );
      await client.query('DELETE FROM sessions WHERE user_id = $1', [saved.rows[0]!.id]);
    });
  }

  /** Deletes rows that no longer have any effect. */
  async sweep(): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE expires_at <= now()');
    await this.pool.query('DELETE FROM login_attempts WHERE attempted_at <= now() - $1::interval', [
      ATTEMPT_WINDOW,
    ]);
  }
}

function readToken(req: Request): string | undefined {
  for (const part of req.headers.cookie?.split(';') ?? []) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return undefined;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// scrypt is slow and memory-hard on purpose. The async version keeps the event loop free.
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt!), key!);
}

const UNKNOWN_USER_HASH = hashPassword(randomUUID());
