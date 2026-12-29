import type { Client, Pool } from './db.js';
import { withTransaction } from './db.js';

export interface ConcertSeed {
  name: string;
  venue: string;
  startsAt: string;
  capacity: { VIP: number; FRONT_ROW: number; GA: number };
}

const PRICE_CENTS = { VIP: 10_000, FRONT_ROW: 5_000, GA: 1_000 } as const;

const DEMO_CONCERTS: ConcertSeed[] = [
  {
    name: 'Midnight Echo: World Tour',
    venue: 'Harbour Arena, Singapore',
    startsAt: '2027-06-12T12:00:00Z',
    capacity: { VIP: 50, FRONT_ROW: 100, GA: 500 },
  },
  {
    name: 'Paper Lanterns: One Night Only',
    venue: 'The Foundry, London',
    startsAt: '2027-07-03T19:30:00Z',
    // Deliberately small, so that selling out is easy to demonstrate.
    capacity: { VIP: 3, FRONT_ROW: 5, GA: 20 },
  },
];

export async function insertConcert(client: Client | Pool, seed: ConcertSeed): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'INSERT INTO concerts (name, venue, starts_at) VALUES ($1, $2, $3) RETURNING id',
    [seed.name, seed.venue, seed.startsAt],
  );
  const id = rows[0]!.id;
  for (const tier of ['VIP', 'FRONT_ROW', 'GA'] as const) {
    await client.query('INSERT INTO tiers (concert_id, code, price_cents) VALUES ($1, $2, $3)', [
      id,
      tier,
      PRICE_CENTS[tier],
    ]);
    await client.query(
      `INSERT INTO tickets (concert_id, tier, number)
       SELECT $1, $2, n FROM generate_series(1, $3::int) AS n`,
      [id, tier, seed.capacity[tier]],
    );
  }
  return id;
}

/** Adds demo concerts to an empty database; does nothing otherwise. */
export async function seedIfEmpty(pool: Pool): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(727002)');
    const existing = await client.query('SELECT 1 FROM concerts LIMIT 1');
    if (existing.rowCount) return;
    for (const concert of DEMO_CONCERTS) await insertConcert(client, concert);
  });
}
