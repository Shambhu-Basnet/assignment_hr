/** Queries behind the admin pages. Cancelling a booking lives in bookings.ts. */
import type { BookingStatus, Tier } from './bookings.js';
import { BUYABLE } from './catalog.js';
import type { Pool } from './db.js';
import { withTransaction } from './db.js';
import { AppError } from './errors.js';

export const MAX_TICKETS_PER_TIER = 50_000;

export interface TierInput {
  tier: Tier;
  priceCents: number;
  capacity: number;
}

export interface ConcertInput {
  name: string;
  venue: string;
  startsAt: string;
  tiers: TierInput[];
}

export async function getOverview(pool: Pool) {
  const { rows } = await pool.query(
    `SELECT count(*) FILTER (WHERE status = 'CONFIRMED')::int AS "confirmedBookings",
            COALESCE(sum(total_cents) FILTER (WHERE status = 'CONFIRMED'), 0)::float8 AS "revenueCents",
            count(*) FILTER (WHERE status = 'CANCELLED')::int AS "cancelledBookings",
            count(*) FILTER (WHERE refund_due)::int AS "refundsDue",
            (SELECT count(*)::int FROM tickets WHERE status = 'BOOKED') AS "ticketsSold",
            (SELECT count(*)::int FROM tickets) AS "ticketsTotal"
       FROM bookings`,
  );
  return rows[0];
}

export async function listConcertsWithSales(pool: Pool) {
  const { rows } = await pool.query(
    `WITH stock AS (
       SELECT concert_id, tier, count(*)::int AS capacity,
              count(*) FILTER (WHERE status = 'BOOKED')::int AS sold,
              count(*) FILTER (WHERE ${BUYABLE})::int AS available
         FROM tickets GROUP BY concert_id, tier
     ), sales AS (
       SELECT concert_id, count(*)::int AS bookings,
              COALESCE(sum(total_cents) FILTER (WHERE status = 'CONFIRMED'), 0)::float8 AS revenue
         FROM bookings GROUP BY concert_id
     )
     SELECT c.id, c.name, c.venue, c.starts_at AS "startsAt",
            COALESCE(s.revenue, 0) AS "revenueCents",
            COALESCE(s.bookings, 0) AS "bookingCount",
            (SELECT json_agg(json_build_object(
                      'tier', t.code, 'priceCents', t.price_cents,
                      'capacity', COALESCE(k.capacity, 0), 'sold', COALESCE(k.sold, 0),
                      'available', COALESCE(k.available, 0)) ORDER BY t.price_cents DESC, t.code)
               FROM tiers t LEFT JOIN stock k ON k.concert_id = t.concert_id AND k.tier = t.code
              WHERE t.concert_id = c.id) AS tiers
       FROM concerts c LEFT JOIN sales s ON s.concert_id = c.id
      ORDER BY c.starts_at, c.poster_no`,
  );
  return rows;
}

export async function createConcert(pool: Pool, input: ConcertInput): Promise<string> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO concerts (name, venue, starts_at) VALUES ($1, $2, $3) RETURNING id',
      [input.name, input.venue, input.startsAt],
    );
    const id = rows[0]!.id;
    for (const { tier, priceCents, capacity } of input.tiers) {
      await client.query('INSERT INTO tiers (concert_id, code, price_cents) VALUES ($1, $2, $3)', [
        id,
        tier,
        priceCents,
      ]);
      await client.query(
        `INSERT INTO tickets (concert_id, tier, number)
         SELECT $1, $2, n FROM generate_series(1, $3::int) AS n`,
        [id, tier, capacity],
      );
    }
    return id;
  });
}

/**
 * Prices may change at any time: each booking keeps the price it was made at.
 * Capacity can only grow, because existing tickets may already be sold or held.
 */
export async function updateConcert(pool: Pool, id: string, input: ConcertInput): Promise<void> {
  await withTransaction(pool, async (client) => {
    // Also makes two admins editing the same concert take turns.
    const updated = await client.query(
      'UPDATE concerts SET name = $2, venue = $3, starts_at = $4 WHERE id = $1',
      [id, input.name, input.venue, input.startsAt],
    );
    if (!updated.rowCount) throw new AppError(404, 'CONCERT_NOT_FOUND', 'Concert not found.');

    for (const { tier, priceCents, capacity } of input.tiers) {
      await client.query('UPDATE tiers SET price_cents = $3 WHERE concert_id = $1 AND code = $2', [
        id,
        tier,
        priceCents,
      ]);
      const { rows } = await client.query<{ current: number }>(
        `SELECT COALESCE(max(number), 0) AS current FROM tickets WHERE concert_id = $1 AND tier = $2`,
        [id, tier],
      );
      const current = rows[0]!.current;
      if (capacity < current) {
        throw new AppError(
          409,
          'CAPACITY_REDUCED',
          `Capacity can only be increased. ${tier} already has ${current} tickets.`,
        );
      }
      await client.query(
        `INSERT INTO tickets (concert_id, tier, number)
         SELECT $1, $2, n FROM generate_series($3::int + 1, $4::int) AS n`,
        [id, tier, current, capacity],
      );
    }
  });
}

/** Only for concerts nobody has tried to book, so no sales history is ever lost. */
export async function deleteConcert(pool: Pool, id: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    // This lock makes new bookings wait: their foreign key check needs the row.
    const found = await client.query('SELECT 1 FROM concerts WHERE id = $1 FOR UPDATE', [id]);
    if (!found.rowCount) throw new AppError(404, 'CONCERT_NOT_FOUND', 'Concert not found.');
    const booked = await client.query('SELECT 1 FROM bookings WHERE concert_id = $1 LIMIT 1', [id]);
    if (booked.rowCount) {
      throw new AppError(409, 'HAS_BOOKINGS', 'This concert has bookings, so it cannot be deleted.');
    }
    await client.query('DELETE FROM tickets WHERE concert_id = $1', [id]);
    await client.query('DELETE FROM tiers WHERE concert_id = $1', [id]);
    await client.query('DELETE FROM concerts WHERE id = $1', [id]);
  });
}

export interface BookingFilter {
  concertId?: string | undefined;
  status?: BookingStatus | undefined;
  /** Start of a booking reference, or part of a buyer's email. */
  search?: string | undefined;
  /** ID of the last booking on the previous page. */
  after?: string | undefined;
  limit: number;
}

export async function listBookings(pool: Pool, filter: BookingFilter) {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT b.id, COALESCE(u.email, b.legacy_buyer) AS buyer, b.concert_id AS "concertId", c.name AS "concertName",
            b.status, b.total_cents AS "totalCents", b.refund_due AS "refundDue",
            b.created_at AS "createdAt",
            (SELECT json_agg(json_build_object('tier', i.tier, 'quantity', i.quantity)
                             ORDER BY i.unit_price_cents DESC)
               FROM booking_items i WHERE i.booking_id = b.id) AS items
       FROM bookings b JOIN concerts c ON c.id = b.concert_id
       LEFT JOIN users u ON u.id = b.user_id -- none for bookings older than accounts
      WHERE ($1::uuid IS NULL OR b.concert_id = $1)
        AND ($2::text IS NULL OR b.status = $2)
        AND ($3::text IS NULL OR starts_with(b.id::text, lower($3))
             OR strpos(lower(COALESCE(u.email, b.legacy_buyer)), lower($3)) > 0)
        AND ($4::uuid IS NULL OR (b.created_at, b.id) <
             (SELECT p.created_at, p.id FROM bookings p WHERE p.id = $4))
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT $5`,
    [
      filter.concertId ?? null,
      filter.status ?? null,
      filter.search || null,
      filter.after ?? null,
      filter.limit + 1, // one extra row tells us if there is a next page
    ],
  );
  const bookings = rows.slice(0, filter.limit);
  return { bookings, nextAfter: rows.length > filter.limit ? bookings.at(-1)!.id : null };
}
