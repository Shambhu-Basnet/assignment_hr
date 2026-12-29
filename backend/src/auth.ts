import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

const SESSION_MS = 8 * 60 * 60 * 1000;

/**
 * One shared admin password, exchanged for a signed token that expires.
 * The signing key comes from the password, so every API server accepts the same
 * tokens without shared state, and changing the password ends all sessions.
 */
export class AdminAuth {
  private readonly key: Buffer | null;

  /** Without a password the admin API stays closed. */
  constructor(password: string | undefined) {
    this.key = password ? derive(password) : null;
  }

  login(password: string): { token: string; expiresAt: number } {
    if (!this.key) {
      throw new AppError(503, 'ADMIN_DISABLED', 'Admin access is off. Set ADMIN_PASSWORD on the server.');
    }
    if (!timingSafeEqual(derive(password), this.key)) {
      throw new AppError(401, 'WRONG_PASSWORD', 'That password is not correct.');
    }
    const expiresAt = Date.now() + SESSION_MS;
    return { token: `${expiresAt}.${sign(this.key, String(expiresAt))}`, expiresAt };
  }

  readonly require: RequestHandler = (req, _res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (!this.key || !isValid(this.key, token)) {
      throw new AppError(401, 'UNAUTHORIZED', 'Please sign in as an admin.');
    }
    next();
  };
}

const derive = (password: string) => scryptSync(password, 'ticket-booking-admin', 32);

const sign = (key: Buffer, value: string) => createHmac('sha256', key).update(value).digest('hex');

function isValid(key: Buffer, token: string): boolean {
  const [expiresAt = '', signature = ''] = token.split('.');
  const given = Buffer.from(signature);
  const expected = Buffer.from(sign(key, expiresAt));
  return (
    given.length === expected.length &&
    timingSafeEqual(given, expected) &&
    Number(expiresAt) > Date.now()
  );
}
