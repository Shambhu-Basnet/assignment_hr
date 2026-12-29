import type { Pool } from './db.js';
import { AppError } from './errors.js';

/**
 * A ticket can be bought if it is free, or if its hold has run out. Checking the
 * expiry here means an abandoned hold frees itself on time, even if the sweeper
 * is down. Shared by the display queries and the booking query so they agree.
 */
export const BUYABLE = `(status = 'AVAILABLE' OR (status = 'HELD' AND hold_expires_at <= now()))`;

/**
 * Which artwork a concert gets, from 0 to 19. The shop combines 5 colour pairs and 4
 * patterns, so 20 concerts in a row look different. Does not reveal the real count.
 */
export const POSTER = '(c.poster_no - 1) % 20';

export async function listConcerts(pool: Pool) {
  const { rows } = await pool.query(
    `SELECT c.id, ${POSTER} AS poster, c.name, c.venue, c.starts_at AS "startsAt",
            (SELECT min(t.price_cents) FROM tiers t
              WHERE t.concert_id = c.id AND EXISTS (
                SELECT 1 FROM tickets
                 WHERE concert_id = t.concert_id AND tier = t.code AND ${BUYABLE}
              )) AS "fromCents" -- NULL when sold out
       FROM concerts c ORDER BY c.starts_at, c.poster_no`,
  );
  return rows;
}

export async function getAvailability(pool: Pool, concertId: string) {
  const { rows } = await pool.query(
    `SELECT t.code AS tier, t.price_cents AS "priceCents",
            (SELECT count(*)::int FROM tickets
              WHERE concert_id = t.concert_id AND tier = t.code AND ${BUYABLE}) AS available,
            -- Tickets are numbered 1..n without gaps, so the highest number is the capacity.
            (SELECT COALESCE(max(number), 0) FROM tickets
              WHERE concert_id = t.concert_id AND tier = t.code) AS capacity
       FROM tiers t
      WHERE t.concert_id = $1
      ORDER BY t.price_cents DESC`,
    [concertId],
  );
  if (rows.length === 0) throw new AppError(404, 'CONCERT_NOT_FOUND', 'Concert not found.');
  return { concertId, currency: 'USD', tiers: rows };
}

/** Lists individual available tickets, paged by ticket number. */
export async function listAvailableTickets(
  pool: Pool,
  concertId: string,
  tier: string,
  after: number,
  limit: number,
) {
  const { rows } = await pool.query<{ number: number }>(
    `SELECT number FROM tickets
      WHERE concert_id = $1 AND tier = $2 AND number > $3 AND ${BUYABLE}
      ORDER BY number LIMIT $4`,
    [concertId, tier, after, limit + 1], // one extra row tells us if there is a next page
  );
  const numbers = rows.slice(0, limit).map((r) => r.number);
  return { tier, numbers, nextAfter: rows.length > limit ? numbers.at(-1)! : null };
}
