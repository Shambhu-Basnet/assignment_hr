import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from '../src/db.js';

const cookies = new Map<string, Promise<string>>();

/** Signs in a test user by name. Skips password hashing, which is slow on purpose. */
export function signedInCookie(pool: Pool, name: string, role = 'BUYER'): Promise<string> {
  let cookie = cookies.get(name);
  if (!cookie) cookies.set(name, (cookie = create(pool, name, role)));
  return cookie;
}

async function create(pool: Pool, name: string, role: string): Promise<string> {
  const id = randomUUID();
  const token = randomUUID();
  await pool.query(
    "INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, 'none', $4)",
    [id, `${name}@example.com`, name, role],
  );
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
    [createHash('sha256').update(token).digest('hex'), id],
  );
  return `session=${token}`;
}
