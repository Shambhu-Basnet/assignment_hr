/**
 * These run against a real Postgres, because row locking cannot be shown with mocks.
 * Two API servers with separate connection pools share one database, so the tests
 * also prove that nothing relies on state inside a single Node process.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { BookingService, type BookingRequest } from '../src/bookings.js';
import { createPool, migrate, type Pool } from '../src/db.js';
import { SimulatedPayments, type PaymentProvider } from '../src/payments.js';
import { insertConcert } from '../src/seed.js';

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tickets_test';

const pools: Pool[] = [];
const servers: Server[] = [];
const urls: string[] = [];
let pool: Pool;

beforeAll(async () => {
  await recreateDatabase(TEST_URL);
  for (let i = 0; i < 2; i++) {
    const p = createPool(TEST_URL, 20);
    pools.push(p);
    if (i === 0) await migrate(p);
    const app = createApp(p, new BookingService(p, new SimulatedPayments(5), 60));
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    servers.push(server);
    urls.push(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  }
  pool = pools[0]!;
});

afterAll(async () => {
  for (const s of servers) await new Promise((resolve) => s.close(resolve));
  for (const p of pools) await p.end();
});

// --- Double-booking ---------------------------------------------------------

test('200 parallel buyers for 50 tickets: exactly 50 succeed', async () => {
  const concertId = await concert({ VIP: 50 });
  const results = await Promise.all(
    range(200).map((i) => post(i, { concertId, items: [{ tier: 'VIP', quantity: 1 }] })),
  );

  const won = results.filter((r) => r.status === 201);
  expect(won).toHaveLength(50);
  expect(results.every((r) => [201, 409, 503].includes(r.status))).toBe(true);

  const sold = won.map((r) => r.body.booking.tickets[0].number);
  expect(new Set(sold).size).toBe(50); // every winner has a different ticket
  expect(await available(concertId, 'VIP')).toBe(0);
});

test('parallel mixed orders never oversell, never deadlock and never sell partially', async () => {
  const concertId = await concert({ VIP: 20, FRONT_ROW: 30, GA: 40 });
  const results = await Promise.all(
    range(120).map((i) => {
      const items = [
        { tier: 'VIP', quantity: 1 + (i % 2) },
        { tier: 'GA', quantity: 1 + (i % 4) },
        { tier: 'FRONT_ROW', quantity: 1 + (i % 3) },
      ];
      // Alternate the tier order, which would deadlock if locks were waited on.
      return post(i, { concertId, items: i % 2 ? items : items.reverse() });
    }),
  );
  expect(results.every((r) => [201, 409, 503].includes(r.status))).toBe(true);

  const won = results.filter((r) => r.status === 201);
  expect(won.length).toBeGreaterThan(0);
  for (const { body } of won) {
    const ordered = body.booking.items.reduce((n: number, i: any) => n + i.quantity, 0);
    expect(body.booking.tickets).toHaveLength(ordered);
  }
  const sold = won.flatMap((r) => r.body.booking.tickets.map((t: any) => `${t.tier}-${t.number}`));
  expect(new Set(sold).size).toBe(sold.length);
});

test('an order is all-or-nothing across tiers', async () => {
  const concertId = await concert({ VIP: 5, GA: 1 });
  const res = await post(0, {
    concertId,
    items: [{ tier: 'VIP', quantity: 2 }, { tier: 'GA', quantity: 2 }],
  });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('NOT_ENOUGH_TICKETS');
  expect(await available(concertId, 'VIP')).toBe(5);
});

// --- Idempotency ------------------------------------------------------------

test('the same key sent 10 times in parallel creates one booking', async () => {
  const concertId = await concert({ GA: 20 });
  const key = randomUUID();
  const order = { concertId, items: [{ tier: 'GA', quantity: 2 }] };
  const results = await Promise.all(range(10).map((i) => post(i, order, key, 'same-user')));

  expect(new Set(results.map((r) => r.body.booking.id)).size).toBe(1);
  // Repeats that arrive during payment see 202, later ones see 201.
  expect(results.every((r) => [201, 202].includes(r.status))).toBe(true);
  expect(await available(concertId, 'GA')).toBe(18);
  expect((await post(0, order, key, 'same-user')).status).toBe(201);
});

test('reusing a key for a different order is rejected', async () => {
  const concertId = await concert({ GA: 20 });
  const key = randomUUID();
  await post(0, { concertId, items: [{ tier: 'GA', quantity: 1 }] }, key, 'u');
  const res = await post(0, { concertId, items: [{ tier: 'GA', quantity: 2 }] }, key, 'u');
  expect(res.status).toBe(422);
  expect(await available(concertId, 'GA')).toBe(19);
});

// --- Payment problems -------------------------------------------------------

test('a declined payment releases the tickets', async () => {
  const concertId = await concert({ VIP: 2 });
  const res = await post(0, {
    concertId,
    items: [{ tier: 'VIP', quantity: 2 }],
    simulatePayment: 'failure',
  });
  expect(res.status).toBe(402);
  expect(res.body.booking.status).toBe('FAILED');
  expect(await available(concertId, 'VIP')).toBe(2);
});

test('if payment outlasts the hold, the next buyer keeps the ticket and the first is refunded', async () => {
  const concertId = await concert({ VIP: 1 });
  const slowPayments = new SimulatedPayments(1_500);
  const slow = new BookingService(pool, slowPayments, 1);
  const fast = new BookingService(pool, new SimulatedPayments(0), 60);

  const first = slow.book(request(concertId));
  await sleep(1_100); // the hold has expired, the payment is still running
  const second = await fast.book(request(concertId));
  expect(second.status).toBe('CONFIRMED');

  const late = await first;
  expect(late.status).toBe('EXPIRED');
  expect(slowPayments.state.get(late.id)).toBe('cancelled');
  expect((await fast.get(second.id)).tickets).toHaveLength(1);
  expect(await refundsDue()).toBe(0);
});

test('an unknown payment result stays pending, then the sweeper cancels it', async () => {
  const concertId = await concert({ VIP: 1 });
  const payments = new SimulatedPayments(0);
  const timesOutAfterCharging: PaymentProvider = {
    async charge(r) {
      await payments.charge(r);
      throw new Error('simulated timeout');
    },
    cancel: (key) => payments.cancel(key),
  };
  const service = new BookingService(pool, timesOutAfterCharging, 1);

  const booking = await service.book(request(concertId));
  expect(booking.status).toBe('PENDING');
  expect(await available(concertId, 'VIP')).toBe(0);

  await sleep(1_100);
  expect(await available(concertId, 'VIP')).toBe(1); // freed on time, before any sweep
  await service.sweep();
  expect((await service.get(booking.id)).status).toBe('EXPIRED');
  expect(payments.state.get(booking.id)).toBe('cancelled');
});

test('a failed refund is retried by the sweeper', async () => {
  const concertId = await concert({ VIP: 1 });
  const payments = new SimulatedPayments(1_200);
  let failures = 1;
  const flaky: PaymentProvider = {
    charge: (r) => payments.charge(r),
    async cancel(key) {
      if (failures-- > 0) throw new Error('simulated outage');
      await payments.cancel(key);
    },
  };
  const service = new BookingService(pool, flaky, 1);
  const booking = await service.book(request(concertId));
  expect(booking.status).toBe('EXPIRED');
  expect(await refundsDue()).toBe(1);
  await service.sweep();
  expect(await refundsDue()).toBe(0);
  expect(payments.state.get(booking.id)).toBe('cancelled');
});

// --- API validation ---------------------------------------------------------

test('invalid requests get 400 and unknown concerts 404', async () => {
  const concertId = await concert({ GA: 5 });
  const bad = [
    { concertId, items: [] },
    { concertId, items: [{ tier: 'GA', quantity: 0 }] },
    { concertId, items: [{ tier: 'GA', quantity: 1.5 }] },
    { concertId, items: [{ tier: 'BALCONY', quantity: 1 }] },
    { concertId, items: [{ tier: 'GA', quantity: 1 }, { tier: 'GA', quantity: 1 }] },
  ];
  for (const body of bad) expect((await post(0, body)).status).toBe(400);
  expect((await post(0, { concertId: 999_999, items: [{ tier: 'GA', quantity: 1 }] })).status).toBe(404);
  expect((await fetch(`${urls[0]}/api/bookings/not-a-uuid`)).status).toBe(400);
});

test('available tickets are listed page by page', async () => {
  const concertId = await concert({ GA: 5 });
  await post(0, { concertId, items: [{ tier: 'GA', quantity: 1 }] });
  const page = async (after: number) =>
    (await fetch(`${urls[0]}/api/concerts/${concertId}/tickets?tier=GA&limit=2&after=${after}`)).json();
  expect(await page(0)).toEqual({ tier: 'GA', numbers: [2, 3], nextAfter: 3 });
  expect(await page(3)).toEqual({ tier: 'GA', numbers: [4, 5], nextAfter: null });
});

// --- Helpers ----------------------------------------------------------------

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function concert(capacity: Partial<Record<'VIP' | 'FRONT_ROW' | 'GA', number>>) {
  return insertConcert(pool, {
    name: 'Test',
    venue: 'Test',
    startsAt: '2030-01-01T00:00:00Z',
    capacity: { VIP: 0, FRONT_ROW: 0, GA: 0, ...capacity },
  });
}

function request(concertId: number): BookingRequest {
  return {
    userId: randomUUID(),
    idempotencyKey: randomUUID(),
    concertId,
    items: [{ tier: 'VIP', quantity: 1 }],
    simulatePayment: 'success',
  };
}

/** Sends a booking, spreading requests over both servers. */
async function post(i: number, body: unknown, key = randomUUID() as string, user = `user-${i}`) {
  const res = await fetch(`${urls[i % urls.length]}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-User-Id': user, 'Idempotency-Key': key },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function available(concertId: number, tier: string): Promise<number> {
  const res = await fetch(`${urls[0]}/api/concerts/${concertId}/availability`);
  const body = (await res.json()) as any;
  return body.tiers.find((t: any) => t.tier === tier).available;
}

async function refundsDue(): Promise<number> {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM bookings WHERE refund_due');
  return rows[0].n;
}

async function recreateDatabase(url: string) {
  const name = new URL(url).pathname.slice(1);
  if (!/^[a-z_]*test$/.test(name)) throw new Error(`Refusing to drop "${name}": name must end in "test"`);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
}
