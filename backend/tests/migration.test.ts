import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createPool, migrate, type Pool } from '../src/db.js';
import { insertConcert } from '../src/seed.js';
import { recreateDatabase } from './recreateDatabase.js';

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tickets_test';

let pool: Pool;
const userId = randomUUID();

beforeAll(async () => {
  await recreateDatabase(TEST_URL);
  pool = createPool(TEST_URL, 2);
});
afterAll(() => pool.end());

test('switching to UUIDs keeps every booking, tier and ticket with its concert', async () => {
  await pool.query('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY)');
  for (const name of ['001_init.sql', '002_admin.sql', '003_users.sql']) {
    await pool.query(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
    await pool.query('INSERT INTO schema_migrations VALUES ($1)', [name]);
  }
  await pool.query(`
    INSERT INTO concerts (name, venue, starts_at) VALUES ('A', 'v', now()), ('B', 'v', now()), ('C', 'v', now());
    DELETE FROM concerts WHERE name = 'B'; -- leaves a gap in the old numbers
    INSERT INTO tiers SELECT id, 'GA', id * 100 FROM concerts;
    INSERT INTO users (id, email, name, password_hash) VALUES ('${userId}', 'c@example.com', 'C', 'none');
    INSERT INTO bookings (id, user_id, concert_id, status, total_cents, idempotency_key, request_hash, hold_expires_at)
      SELECT gen_random_uuid(), CASE name WHEN 'C' THEN '${userId}' ELSE 'old-name' END, id, 'CONFIRMED', 100, 'k', 'h', now() FROM concerts;
    INSERT INTO tickets (concert_id, tier, number, status, booking_id)
      SELECT concert_id, 'GA', 1, 'BOOKED', id FROM bookings;
    INSERT INTO tickets (concert_id, tier, number) SELECT concert_id, 'GA', 2 FROM bookings;
    INSERT INTO login_attempts (email) VALUES ('a@example.com');`);

  await migrate(pool);

  const { rows } = await pool.query(`
    SELECT c.name, c.poster_no, b.user_id, b.legacy_buyer, r.price_cents, count(t.*)::int AS tickets,
           count(t.booking_id)::int AS booked, bool_and(t.booking_id IS NULL OR t.booking_id = b.id) AS linked
      FROM concerts c JOIN bookings b ON b.concert_id = c.id JOIN tiers r ON r.concert_id = c.id
      JOIN tickets t ON t.concert_id = c.id
     GROUP BY c.id, b.id, r.price_cents ORDER BY c.name`);
  expect(rows).toEqual([
    { name: 'A', poster_no: 1, user_id: null, legacy_buyer: 'old-name', price_cents: 100, tickets: 2, booked: 1, linked: true },
    { name: 'C', poster_no: 3, user_id: userId, legacy_buyer: null, price_cents: 300, tickets: 2, booked: 1, linked: true },
  ]);

  // Every id column is a UUID now, and the indexes and foreign keys are back.
  const ids = await pool.query(`
    SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND (column_name = 'id' OR column_name LIKE '%\\_id') AND data_type <> 'uuid'`);
  expect(ids.rows).toEqual([]);
  const count = async (sql: string) => (await pool.query(sql)).rowCount;
  expect(await count(`SELECT 1 FROM pg_indexes WHERE indexname IN
    ('tickets_unsold_idx', 'tickets_concert_id_tier_number_key', 'bookings_concert_idx')`)).toBe(3);
  expect(await count(`SELECT 1 FROM pg_constraint WHERE contype = 'f' AND conrelid IN
    ('tiers'::regclass, 'bookings'::regclass, 'tickets'::regclass)`)).toBe(5);

  const id = await insertConcert(pool, {
    name: 'D', venue: 'v', startsAt: '2030-01-01T00:00:00Z', capacity: { VIP: 1, FRONT_ROW: 1, GA: 1 },
  });
  const added = await pool.query('SELECT poster_no FROM concerts WHERE id = $1', [id]);
  expect(added.rows[0].poster_no).toBe(4);
});
