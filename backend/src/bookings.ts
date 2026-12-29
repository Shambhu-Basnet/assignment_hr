/**
 * Booking flow: HOLD -> PAY -> CONFIRM.
 *
 *   Transaction 1  lock free tickets, mark them HELD with an expiry
 *   (no tx)        call the payment provider
 *   Transaction 2  turn HELD into BOOKED, if we still own every ticket
 *
 * Payment is outside any transaction on purpose. It is a slow network call, and
 * making it inside one would keep row locks and a pooled connection busy.
 *
 * All coordination happens in Postgres and none in Node, so this stays correct
 * with any number of API servers.
 */
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BUYABLE, POSTER } from './catalog.js';
import type { Client, Pool } from './db.js';
import { withTransaction } from './db.js';
import { AppError } from './errors.js';
import type { PaymentOutcome, PaymentProvider } from './payments.js';

export type Tier = 'VIP' | 'FRONT_ROW' | 'GA';
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';

export interface BookingRequest {
  userId: string;
  idempotencyKey: string;
  concertId: string;
  items: { tier: Tier; quantity: number }[];
  /** The total shown to the buyer. The order is refused if it no longer matches. */
  expectedTotalCents?: number | undefined;
  simulatePayment: PaymentOutcome;
}

export interface Booking {
  id: string;
  /** Null for bookings made before accounts existed. */
  userId: string | null;
  concertId: string;
  status: BookingStatus;
  totalCents: number;
  items: { tier: Tier; quantity: number; unitPriceCents: number }[];
  /** Filled in once the booking is confirmed. */
  tickets: { tier: Tier; number: number }[];
}

/** Enough tickets exist, but other buyers have some locked right now. */
class ContentionError extends Error {}

/** Lists tickets from the best tier down. */
const TIER_ORDER = `array_position(ARRAY['VIP', 'FRONT_ROW', 'GA'], t.tier)`;

const MAX_HOLD_ATTEMPTS = 6;

export class BookingService {
  constructor(
    private readonly pool: Pool,
    private readonly payments: PaymentProvider,
    private readonly holdSeconds: number,
  ) {}

  async book(request: BookingRequest): Promise<Booking> {
    const hold = await this.holdWithRetry(request);
    // A repeat of an earlier request: report that booking, never charge again.
    if (hold.duplicate) return this.get(hold.bookingId);

    let approved: boolean;
    try {
      ({ approved } = await this.payments.charge({
        idempotencyKey: hold.bookingId,
        amountCents: hold.totalCents,
        simulate: request.simulatePayment,
      }));
    } catch (err) {
      // A timeout does not tell us whether the customer was charged. Leave the
      // booking PENDING: the sweeper cancels the payment when the hold expires.
      console.error(`Payment result unknown for booking ${hold.bookingId}`, err);
      return this.get(hold.bookingId);
    }

    if (approved) await this.confirm(hold.bookingId);
    else await this.close(hold.bookingId, 'FAILED');
    return this.get(hold.bookingId);
  }

  async get(bookingId: string): Promise<Booking> {
    const { rows } = await this.pool.query<Booking>(
      `SELECT b.id, b.user_id AS "userId", b.concert_id AS "concertId", b.status,
              b.total_cents AS "totalCents",
              (SELECT json_agg(json_build_object('tier', i.tier, 'quantity', i.quantity,
                                                 'unitPriceCents', i.unit_price_cents)
                               ORDER BY i.unit_price_cents DESC)
                 FROM booking_items i WHERE i.booking_id = b.id) AS items,
              COALESCE((SELECT json_agg(json_build_object('tier', t.tier, 'number', t.number)
                                        ORDER BY ${TIER_ORDER}, t.number)
                 FROM tickets t WHERE t.booking_id = b.id AND t.status = 'BOOKED'), '[]') AS tickets
         FROM bookings b WHERE b.id = $1`,
      [bookingId],
    );
    if (!rows[0]) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    return rows[0];
  }

  /** A buyer's latest bookings, newest first. */
  async listForUser(userId: string) {
    const { rows } = await this.pool.query(
      `SELECT b.id, b.status, b.total_cents AS "totalCents", b.created_at AS "createdAt",
              c.id AS "concertId", ${POSTER} AS poster, c.name AS "concertName", c.venue, c.starts_at AS "startsAt",
              (SELECT json_agg(json_build_object('tier', i.tier, 'quantity', i.quantity)
                               ORDER BY i.unit_price_cents DESC)
                 FROM booking_items i WHERE i.booking_id = b.id) AS items,
              COALESCE((SELECT json_agg(json_build_object('tier', t.tier, 'number', t.number)
                                        ORDER BY ${TIER_ORDER}, t.number)
                 FROM tickets t WHERE t.booking_id = b.id AND t.status = 'BOOKED'), '[]') AS tickets
         FROM bookings b JOIN concerts c ON c.id = b.concert_id
        WHERE b.user_id = $1
        ORDER BY b.created_at DESC, b.id DESC
        LIMIT 100`,
      [userId],
    );
    return rows;
  }

  /** Admin action: refunds a confirmed booking and puts its tickets back on sale. */
  async cancel(bookingId: string): Promise<Booking> {
    const cancelled = await withTransaction(this.pool, async (client) => {
      // refund_due is saved with the cancellation, so a crash cannot lose the refund.
      const updated = await client.query(
        `UPDATE bookings SET status = 'CANCELLED', refund_due = TRUE
          WHERE id = $1 AND status = 'CONFIRMED'`,
        [bookingId],
      );
      if (!updated.rowCount) return false;
      await client.query(
        `UPDATE tickets SET status = 'AVAILABLE', booking_id = NULL WHERE booking_id = $1`,
        [bookingId],
      );
      return true;
    });
    if (cancelled) await this.settleRefund(bookingId);

    const booking = await this.get(bookingId);
    // Cancelling twice is harmless; any other status has nothing to refund.
    if (booking.status !== 'CANCELLED') {
      throw new AppError(409, 'NOT_CANCELLABLE', 'Only confirmed bookings can be cancelled.');
    }
    return booking;
  }

  /**
   * Cleans up bookings whose hold ran out (for example after a server crash) and
   * finishes any refund still owed. Safe to run on every server at once.
   */
  async sweep(): Promise<void> {
    const expired = await this.pool.query<{ id: string }>(
      `SELECT id FROM bookings WHERE status = 'PENDING' AND hold_expires_at <= now() LIMIT 100`,
    );
    for (const { id } of expired.rows) await this.close(id, 'EXPIRED');

    const refunds = await this.pool.query<{ id: string }>(
      'SELECT id FROM bookings WHERE refund_due LIMIT 100',
    );
    for (const { id } of refunds.rows) await this.settleRefund(id);
  }

  // --- Step 1: hold ---------------------------------------------------------

  private async holdWithRetry(request: BookingRequest) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await withTransaction(this.pool, (client) => this.hold(client, request));
      } catch (err) {
        if (!(err instanceof ContentionError)) throw err;
        if (attempt === MAX_HOLD_ATTEMPTS) {
          throw new AppError(503, 'HIGH_DEMAND', 'Demand is very high right now. Please try again.');
        }
        // Random delay, so that competing requests do not retry in step.
        await sleep(Math.random() * 40 * attempt);
      }
    }
  }

  private async hold(client: Client, request: BookingRequest) {
    const { concertId, items } = request;

    // The server decides the price. A price sent by the client is never trusted.
    const tiers = await client.query<{ code: Tier; price_cents: number }>(
      'SELECT code, price_cents FROM tiers WHERE concert_id = $1',
      [concertId],
    );
    if (!tiers.rowCount) throw new AppError(404, 'CONCERT_NOT_FOUND', 'Concert not found.');
    const prices = new Map(tiers.rows.map((t) => [t.code, t.price_cents]));
    const totalCents = items.reduce((sum, i) => sum + prices.get(i.tier)! * i.quantity, 0);

    // IDEMPOTENCY. If the same key arrives twice in parallel, the second INSERT
    // waits on the unique index until the first transaction finishes. It then
    // inserts nothing (first committed) or goes ahead (first rolled back).
    const bookingId = randomUUID();
    const requestHash = hashRequest(request);
    const inserted = await client.query(
      `INSERT INTO bookings
         (id, user_id, concert_id, total_cents, idempotency_key, request_hash, hold_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))
       ON CONFLICT (user_id, idempotency_key) DO NOTHING`,
      [bookingId, request.userId, concertId, totalCents, request.idempotencyKey, requestHash, this.holdSeconds],
    );
    if (!inserted.rowCount) {
      const existing = await client.query<{ id: string; request_hash: string }>(
        'SELECT id, request_hash FROM bookings WHERE user_id = $1 AND idempotency_key = $2',
        [request.userId, request.idempotencyKey],
      );
      const original = existing.rows[0]!;
      if (original.request_hash !== requestHash) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different order.');
      }
      return { bookingId: original.id, totalCents, duplicate: true };
    }

    // After the duplicate check, so a retry still finds the booking it already made.
    if (request.expectedTotalCents !== undefined && request.expectedTotalCents !== totalCents) {
      throw new AppError(409, 'PRICE_CHANGED', 'The price has changed. Check the new total and book again.');
    }

    for (const { tier, quantity } of items) {
      // DOUBLE-BOOKING PROTECTION.
      // FOR UPDATE locks each returned row until this transaction ends, so no
      //   other transaction can take the same ticket. Postgres also re-checks the
      //   WHERE clause on the newest row version after locking, so a ticket that
      //   was sold a moment ago is not returned.
      // SKIP LOCKED makes other buyers move on to the next free ticket instead of
      //   queueing behind us. As nobody waits for a ticket here, mixed-tier orders
      //   cannot deadlock each other.
      const locked = await client.query<{ id: string }>(
        `SELECT id FROM tickets
          WHERE concert_id = $1 AND tier = $2 AND ${BUYABLE}
          ORDER BY number
          LIMIT $3
          FOR UPDATE SKIP LOCKED`,
        [concertId, tier, quantity],
      );

      if (locked.rows.length < quantity) {
        // Throwing rolls back everything, including tiers already held, so an
        // order is all-or-nothing. But is it sold out, or are tickets only locked
        // by someone who may yet roll back? A plain count ignores locks and tells.
        const { rows } = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM tickets
            WHERE concert_id = $1 AND tier = $2 AND ${BUYABLE}`,
          [concertId, tier],
        );
        if (rows[0]!.n >= quantity) throw new ContentionError();
        throw new AppError(409, 'NOT_ENOUGH_TICKETS', `Not enough ${tierName(tier)} tickets left.`);
      }

      await client.query(
        `UPDATE tickets
            SET status = 'HELD', booking_id = $1,
                hold_expires_at = now() + make_interval(secs => $2)
          WHERE id = ANY($3::uuid[])`,
        [bookingId, this.holdSeconds, locked.rows.map((r) => r.id)],
      );
      await client.query(
        `INSERT INTO booking_items (booking_id, tier, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4)`,
        [bookingId, tier, quantity, prices.get(tier)!],
      );
    }
    return { bookingId, totalCents, duplicate: false };
  }

  // --- Step 3: confirm, or give the tickets back ----------------------------

  private async confirm(bookingId: string): Promise<void> {
    const confirmed = await withTransaction(this.pool, async (client) => {
      // confirm() and close() both lock the booking row first, so a booking can
      // never be confirmed and expired at the same time.
      const { rows } = await client.query<{ status: BookingStatus }>(
        'SELECT status FROM bookings WHERE id = $1 FOR UPDATE',
        [bookingId],
      );
      if (rows[0]?.status !== 'PENDING') return false;

      // If payment took longer than the hold, another buyer may already have some
      // of these tickets. Require every ticket to be still ours, or take none.
      const owned = await client.query<{ all_held: boolean }>(
        `SELECT (SELECT count(*) FROM (
                   SELECT 1 FROM tickets
                    WHERE booking_id = $1 AND status = 'HELD' AND hold_expires_at > now()
                    FOR UPDATE) held)
              = (SELECT sum(quantity) FROM booking_items WHERE booking_id = $1) AS all_held`,
        [bookingId],
      );
      if (!owned.rows[0]!.all_held) return false;

      await client.query(
        `UPDATE tickets SET status = 'BOOKED', hold_expires_at = NULL WHERE booking_id = $1`,
        [bookingId],
      );
      await client.query(`UPDATE bookings SET status = 'CONFIRMED' WHERE id = $1`, [bookingId]);
      return true;
    });
    if (confirmed) return;

    // The customer was charged but we cannot supply the tickets: refund.
    await this.close(bookingId, 'EXPIRED');
    await this.pool.query(
      `UPDATE bookings SET refund_due = TRUE WHERE id = $1 AND status = 'EXPIRED'`,
      [bookingId],
    );
    await this.settleRefund(bookingId);
  }

  /** Ends a PENDING booking without a sale and releases the tickets it still owns. */
  private async close(bookingId: string, status: 'FAILED' | 'EXPIRED'): Promise<void> {
    await withTransaction(this.pool, async (client) => {
      const closed = await client.query(
        `UPDATE bookings SET status = $2, refund_due = $3 WHERE id = $1 AND status = 'PENDING'`,
        [bookingId, status, status === 'EXPIRED'],
      );
      if (!closed.rowCount) return; // someone else already finished this booking
      await client.query(
        `UPDATE tickets SET status = 'AVAILABLE', booking_id = NULL, hold_expires_at = NULL
          WHERE booking_id = $1 AND status = 'HELD'`,
        [bookingId],
      );
    });
  }

  /** Clears refund_due only after the provider accepts, so a crash means a retry. */
  private async settleRefund(bookingId: string): Promise<void> {
    try {
      await this.payments.cancel(bookingId);
      await this.pool.query('UPDATE bookings SET refund_due = FALSE WHERE id = $1', [bookingId]);
    } catch (err) {
      console.error(`Refund for booking ${bookingId} failed; the sweeper will retry`, err);
    }
  }
}

function hashRequest({ concertId, items, simulatePayment }: BookingRequest): string {
  const sorted = items.map((i) => `${i.tier}:${i.quantity}`).sort();
  return createHash('sha256')
    .update(JSON.stringify([concertId, sorted, simulatePayment]))
    .digest('hex');
}

function tierName(tier: Tier): string {
  return { VIP: 'VIP', FRONT_ROW: 'Front Row', GA: 'General Admission' }[tier];
}
