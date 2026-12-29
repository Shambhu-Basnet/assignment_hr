import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { Auth } from '../src/auth.js';
import { BookingService } from '../src/bookings.js';
import { createPool, migrate, type Pool } from '../src/db.js';
import { SimulatedPayments } from '../src/payments.js';
import { insertConcert } from '../src/seed.js';
import { recreateDatabase } from './recreateDatabase.js';

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tickets_test';

let pool: Pool;
let auth: Auth;
let server: Server;
let base: string;

beforeAll(async () => {
  await recreateDatabase(TEST_URL);
  pool = createPool(TEST_URL, 10);
  await migrate(pool);
  auth = new Auth(pool, false);
  server = createApp(pool, new BookingService(pool, new SimulatedPayments(0), 60), auth).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('register, sign out and sign in again', async () => {
  const created = await register('Asha@Example.com');
  expect(created.status).toBe(201);
  expect(created.body.user).toMatchObject({ email: 'asha@example.com', role: 'BUYER' });
  expect(created.setCookie).toMatch(/HttpOnly/);
  expect(created.setCookie).toMatch(/SameSite=Lax/);
  expect((await me(created.cookie)).email).toBe('asha@example.com');

  await call('POST', '/auth/logout', {}, created.cookie);
  expect(await me(created.cookie)).toBeNull(); // the old cookie is dead on the server too

  const back = await login('ASHA@example.com', 'long-password');
  expect(back.status).toBe(200);
  expect(JSON.stringify(back.body)).not.toMatch(/hash/);
  expect((await me(back.cookie)).name).toBe('Test');
});

test('nobody can register as an admin, twice, or with bad details', async () => {
  const sneaky = await call('POST', '/auth/register', {
    email: 'sneaky@example.com', name: 'S', password: 'long-password', role: 'ADMIN',
  });
  expect(sneaky.body.user.role).toBe('BUYER');
  expect((await register('SNEAKY@example.com')).status).toBe(409);
  expect((await register('not-an-email')).status).toBe(400);
  expect((await register('short@example.com', 'short')).status).toBe(400);
});

test('a wrong password and an unknown email get the same answer', async () => {
  await register('real@example.com');
  const wrong = await login('real@example.com', 'wrong-password');
  const unknown = await login('nobody@example.com', 'wrong-password');
  expect(wrong.status).toBe(401);
  expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
});

test('parallel password guesses are limited, even once the right one is found', async () => {
  await register('target@example.com');
  const guesses = await Promise.all(
    Array.from({ length: 15 }, (_, i) => login('target@example.com', `guess-${i}`)),
  );
  // Attempts are counted together, so no more than ten are ever checked.
  expect(guesses.filter((g) => g.status === 401).length).toBeLessThanOrEqual(10);
  expect((await login('target@example.com', 'long-password')).status).toBe(429);

  await pool.query("UPDATE login_attempts SET attempted_at = now() - interval '16 minutes'");
  expect((await login('target@example.com', 'long-password')).status).toBe(200);
});

test('expired sessions stop working and are swept', async () => {
  const { cookie } = await register('late@example.com');
  await pool.query('UPDATE sessions SET expires_at = now()');
  expect(await me(cookie)).toBeNull();
  await auth.sweep();
  expect((await pool.query('SELECT 1 FROM sessions')).rowCount).toBe(0);
});

test('bookings need an account and are private to it', async () => {
  const concertId = await insertConcert(pool, {
    name: 'T', venue: 'T', startsAt: '2030-01-01T00:00:00Z', capacity: { VIP: 5, FRONT_ROW: 0, GA: 0 },
  });
  const owner = (await register('owner@example.com')).cookie;
  const other = (await register('other@example.com')).cookie;
  const order = { concertId, items: [{ tier: 'VIP', quantity: 1 }] };

  expect((await call('POST', '/bookings', order, '')).status).toBe(401);
  // The old demo header must not work as a way in.
  expect((await call('POST', '/bookings', order, '', { 'X-User-Id': 'x' })).status).toBe(401);
  const { booking } = (await call('POST', '/bookings', order, owner)).body;

  expect((await call('GET', `/bookings/${booking.id}`, undefined, owner)).status).toBe(200);
  expect((await call('GET', `/bookings/${booking.id}`, undefined, other)).status).toBe(404);
  expect((await call('GET', `/bookings/${booking.id}`, undefined, '')).status).toBe(401);

  const mine = (await call('GET', '/bookings', undefined, owner)).body.bookings;
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ id: booking.id, concertName: 'T', tickets: [{ tier: 'VIP', number: 1 }] });
  expect((await call('GET', '/bookings', undefined, other)).body.bookings).toEqual([]);
});

test('the configured admin account follows its settings', async () => {
  const squatter = (await register('boss@example.com')).cookie;
  await auth.ensureAdmin('Boss@Example.com', 'first');
  expect(await me(squatter)).toBeNull(); // whoever had the email does not become admin
  expect((await login('boss@example.com', 'long-password')).status).toBe(401);

  const { cookie } = await login('boss@example.com', 'first');
  expect((await call('GET', '/admin/overview', undefined, cookie)).status).toBe(200);
  await auth.ensureAdmin('boss@example.com', 'first'); // a restart changes nothing
  expect(await me(cookie)).not.toBeNull();
  await auth.ensureAdmin('boss@example.com', 'second');
  expect(await me(cookie)).toBeNull();
});

// --- Helpers ----------------------------------------------------------------

async function call(method: string, path: string, body?: unknown, cookie = '', headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'Idempotency-Key': randomUUID(), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const setCookie = res.headers.get('set-cookie') ?? '';
  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as any,
    setCookie,
    cookie: setCookie.split(';')[0]!,
  };
}

const register = (email: string, password = 'long-password') =>
  call('POST', '/auth/register', { email, name: 'Test', password });
const login = (email: string, password: string) => call('POST', '/auth/login', { email, password });
const me = async (cookie: string) => (await call('GET', '/auth/me', undefined, cookie)).body.user;
