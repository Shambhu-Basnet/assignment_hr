import { Router } from 'express';
import { z } from 'zod';
import {
  createConcert,
  deleteConcert,
  getOverview,
  listBookings,
  listConcertsWithSales,
  MAX_TICKETS_PER_TIER,
  updateConcert,
} from './admin.js';
import type { AdminAuth } from './auth.js';
import type { BookingService } from './bookings.js';
import type { Pool } from './db.js';

const concertId = z.coerce.number().int().positive().max(2_147_483_647);

const concertBody = z.object({
  name: z.string().trim().min(1).max(120),
  venue: z.string().trim().min(1).max(120),
  startsAt: z.iso.datetime({ offset: true }),
  tiers: z
    .array(
      z.object({
        tier: z.enum(['VIP', 'FRONT_ROW', 'GA']),
        priceCents: z.number().int().min(1).max(1_000_000),
        capacity: z.number().int().min(0).max(MAX_TICKETS_PER_TIER),
      }),
    )
    .refine((tiers) => tiers.length === 3 && new Set(tiers.map((t) => t.tier)).size === 3, {
      message: 'List VIP, FRONT_ROW and GA once each',
    }),
});

const newConcertBody = concertBody
  .refine((c) => Date.parse(c.startsAt) > Date.now(), {
    path: ['startsAt'],
    message: 'Must be in the future',
  })
  .refine((c) => c.tiers.some((t) => t.capacity > 0), {
    path: ['tiers'],
    message: 'Add at least one ticket',
  });

const bookingQuery = z.object({
  concertId: concertId.optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED', 'CANCELLED']).optional(),
  search: z.string().trim().max(100).optional(),
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function adminRoutes(pool: Pool, bookings: BookingService, auth: AdminAuth) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/login', (req, res) => {
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    res.json(auth.login(password));
  });

  // Everything below needs a valid token.
  router.use(auth.require);

  router.get('/overview', async (_req, res) => {
    res.json(await getOverview(pool));
  });

  router.get('/concerts', async (_req, res) => {
    res.json(await listConcertsWithSales(pool));
  });

  router.post('/concerts', async (req, res) => {
    res.status(201).json({ id: await createConcert(pool, newConcertBody.parse(req.body)) });
  });

  router.put('/concerts/:id', async (req, res) => {
    const id = concertId.parse(req.params.id);
    await updateConcert(pool, id, concertBody.parse(req.body));
    res.json({ id });
  });

  router.delete('/concerts/:id', async (req, res) => {
    await deleteConcert(pool, concertId.parse(req.params.id));
    res.status(204).end();
  });

  router.get('/bookings', async (req, res) => {
    res.json(await listBookings(pool, bookingQuery.parse(req.query)));
  });

  router.post('/bookings/:id/cancel', async (req, res) => {
    res.json({ booking: await bookings.cancel(z.uuid().parse(req.params.id)) });
  });

  return router;
}
