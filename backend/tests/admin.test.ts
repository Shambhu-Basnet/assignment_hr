import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { AdminAuth } from '../src/auth.js';
import { BookingService } from '../src/bookings.js';
import { createPool, migrate, type Pool } from '../src/db.js';
import { SimulatedPayments } from '../src/payments.js';
import { recreateDatabase } from './recreateDatabase.js';

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tickets_test';

const payments = new SimulatedPayments(0);
let pool: Pool;
let server: Server;
let base: string;
let token: string;

beforeAll(async () => {
  await recreateDatabase(TEST_URL);
  pool = createPool(TEST_URL, 10);
  await migrate(pool);
  server = createApp(pool, new BookingService(pool, payments, 60), new AdminAuth('secret')).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  token = (await call('POST', '/admin/login', { password: 'secret' })).body.token;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('admin routes reject missing, forged and expired tokens', async () => {
  const [expiry, signature] = token.split('.');
  const forged = [undefined, 'x', `${Number(expiry) + 1}.${signature}`, `1.${signature}`];
  for (const bad of forged) {
    expect((await call('GET', '/admin/bookings', undefined, bad ?? '')).status).toBe(401);
    expect((await call('POST', `/admin/bookings/${randomUUID()}/cancel`, {}, bad ?? '')).status).toBe(401);
  }
  expect((await call('POST', '/admin/login', { password: 'wrong' })).status).toBe(401);
});

test('without a configured password nobody can sign in', () => {
  expect(() => new AdminAuth(undefined).login('')).toThrow('Admin access is off');
});

test('a created concert is on sale at its own prices', async () => {
  const id = await create({ VIP: 2 });
  const { body } = await call('GET', `/concerts/${id}/availability`);
  expect(body.tiers[0]).toEqual({ tier: 'VIP', priceCents: 12_345, available: 2, capacity: 2 });
  expect((await book(id, 1)).body.booking.totalCents).toBe(12_345);
});

test('invalid concerts are rejected', async () => {
  const bad = [
    { ...concert({ VIP: 1 }), name: ' ' },
    { ...concert({ VIP: 1 }), startsAt: '2001-01-01T00:00:00Z' },
    concert({}),
    { ...concert({ VIP: 1 }), tiers: concert({ VIP: 1 }).tiers.slice(1) },
  ];
  for (const body of bad) expect((await call('POST', '/admin/concerts', body)).status).toBe(400);
});

test('capacity can grow but not shrink, and a failed edit changes nothing', async () => {
  const id = await create({ VIP: 2 });
  expect((await call('PUT', `/admin/concerts/${id}`, concert({ VIP: 5 }))).status).toBe(200);
  expect(await available(id)).toBe(5);
  const shrink = { ...concert({ VIP: 4 }), name: 'Renamed' };
  expect((await call('PUT', `/admin/concerts/${id}`, shrink)).status).toBe(409);
  expect((await sales(id)).name).toBe('Test');
});

test('a buyer who saw an old price is not charged the new one', async () => {
  const id = await create({ VIP: 2 });
  const key = randomUUID();
  const first = await book(id, 1, 12_345, key);
  expect(first.status).toBe(201);
  const edited = concert({ VIP: 2 });
  edited.tiers[0]!.priceCents = 20_000;
  await call('PUT', `/admin/concerts/${id}`, edited);

  const stale = await book(id, 1, 12_345);
  expect(stale.status).toBe(409);
  expect(stale.body.error.code).toBe('PRICE_CHANGED');
  expect(await available(id)).toBe(1);
  // A retry of the booking made before the change still finds that booking.
  expect((await book(id, 1, 12_345, key)).body.booking.id).toBe(first.body.booking.id);
});

test('cancelling refunds once and puts the tickets back on sale', async () => {
  const id = await create({ VIP: 2 });
  const { booking } = (await book(id, 2)).body;
  expect(await available(id)).toBe(0);

  const both = await Promise.all([1, 2].map(() => call('POST', `/admin/bookings/${booking.id}/cancel`)));
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  expect(both[0]!.body.booking.status).toBe('CANCELLED');
  expect(payments.state.get(booking.id)).toBe('cancelled');
  expect(await available(id)).toBe(2);
  expect((await sales(id)).revenueCents).toBe(0);
  const { rows } = await pool.query('SELECT refund_due FROM bookings WHERE id = $1', [booking.id]);
  expect(rows[0].refund_due).toBe(false);

  // Cancelling again must not take the tickets from whoever bought them next.
  expect((await book(id, 2)).status).toBe(201);
  await call('POST', `/admin/bookings/${booking.id}/cancel`);
  expect(await available(id)).toBe(0);
});

test('only confirmed bookings can be cancelled', async () => {
  const id = await create({ VIP: 1 });
  const { booking } = (await book(id, 1, undefined, undefined, 'failure')).body;
  expect((await call('POST', `/admin/bookings/${booking.id}/cancel`)).status).toBe(409);
  expect((await call('POST', `/admin/bookings/${randomUUID()}/cancel`)).status).toBe(404);
});

test('a concert can be deleted only while it has no bookings', async () => {
  const id = await create({ VIP: 1 });
  expect((await call('DELETE', `/admin/concerts/${id}`)).status).toBe(204);
  expect((await call('GET', `/concerts/${id}/availability`)).status).toBe(404);

  const booked = await create({ VIP: 1 });
  await book(booked, 1);
  expect((await call('DELETE', `/admin/concerts/${booked}`)).status).toBe(409);
});

test('bookings are filtered, searched and paged newest first', async () => {
  const id = await create({ VIP: 5 });
  const made: string[] = [];
  for (let i = 0; i < 3; i++) made.unshift((await book(id, 1)).body.booking.id);
  const list = async (query: string) =>
    (await call('GET', `/admin/bookings?concertId=${id}&${query}`)).body;

  const first = await list('limit=2');
  expect(first.bookings.map((b: any) => b.id)).toEqual(made.slice(0, 2));
  const second = await list(`limit=2&after=${first.nextAfter}`);
  expect(second.bookings.map((b: any) => b.id)).toEqual(made.slice(2));
  expect(second.nextAfter).toBeNull();
  expect((await list(`search=${made[1]!.slice(0, 13)}`)).bookings).toHaveLength(1);
  expect((await list('search=BUYER')).bookings).toHaveLength(3);
  expect((await list('search=%25')).bookings).toHaveLength(0);
  expect((await list('status=CANCELLED')).bookings).toHaveLength(0);
});

test('the overview adds up confirmed sales only', async () => {
  const before = (await call('GET', '/admin/overview')).body;
  const id = await create({ VIP: 3 });
  await book(id, 2);
  await book(id, 1, undefined, undefined, 'failure');
  const after = (await call('GET', '/admin/overview')).body;
  expect(after.revenueCents - before.revenueCents).toBe(24_690);
  expect(after.ticketsSold - before.ticketsSold).toBe(2);
  expect(after.confirmedBookings - before.confirmedBookings).toBe(1);
});

// --- Helpers ----------------------------------------------------------------

function concert(capacity: { VIP?: number }) {
  return {
    name: 'Test',
    venue: 'Test',
    startsAt: '2030-01-01T00:00:00Z',
    tiers: [
      { tier: 'VIP', priceCents: 12_345, capacity: capacity.VIP ?? 0 },
      { tier: 'FRONT_ROW', priceCents: 5_000, capacity: 0 },
      { tier: 'GA', priceCents: 1_000, capacity: 0 },
    ],
  };
}

async function create(capacity: { VIP?: number }): Promise<number> {
  const res = await call('POST', '/admin/concerts', concert(capacity));
  expect(res.status).toBe(201);
  return res.body.id;
}

async function call(method: string, path: string, body?: unknown, auth = token, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}`, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const book = (
  concertId: number,
  quantity: number,
  expectedTotalCents?: number,
  key: string = randomUUID(),
  simulatePayment = 'success',
) =>
  call(
    'POST',
    '/bookings',
    { concertId, items: [{ tier: 'VIP', quantity }], expectedTotalCents, simulatePayment },
    '',
    { 'X-User-Id': 'buyer-1', 'Idempotency-Key': key },
  );

const available = async (id: number): Promise<number> =>
  (await call('GET', `/concerts/${id}/availability`)).body.tiers.find((t: any) => t.tier === 'VIP').available;

const sales = async (id: number) =>
  (await call('GET', '/admin/concerts')).body.find((c: any) => c.id === id);
