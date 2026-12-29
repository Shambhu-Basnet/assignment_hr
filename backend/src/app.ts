import express, { type ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { adminRoutes } from './adminRoutes.js';
import type { Auth } from './auth.js';
import type { BookingService, BookingStatus } from './bookings.js';
import { getAvailability, listAvailableTickets, listConcerts } from './catalog.js';
import type { Pool } from './db.js';
import { AppError } from './errors.js';

const tier = z.enum(['VIP', 'FRONT_ROW', 'GA']);
const concertId = z.coerce.number().int().positive().max(2_147_483_647);

const ticketQuery = z.object({
  tier,
  after: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

const bookingHeaders = z.object({
  'idempotency-key': z.string().min(8).max(100),
});

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
const credentials = z.object({ email, password: z.string().min(1).max(200) });
const registration = z.object({
  email,
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});

const bookingBody = z.object({
  concertId: z.number().int().positive().max(2_147_483_647),
  items: z
    .array(z.object({ tier, quantity: z.number().int().min(1).max(10) }))
    .min(1)
    .refine((items) => new Set(items.map((i) => i.tier)).size === items.length, {
      message: 'List each tier only once',
    }),
  // What the buyer saw. If an admin has changed the price since, nothing is charged.
  expectedTotalCents: z.number().int().positive().optional(),
  simulatePayment: z.enum(['success', 'failure']).default('success'),
});

const HTTP_STATUS: Record<BookingStatus, number> = {
  CONFIRMED: 201,
  PENDING: 202, // payment result not known yet; the client should poll
  FAILED: 402,
  EXPIRED: 409,
  CANCELLED: 409,
};

export function createApp(pool: Pool, bookings: BookingService, auth: Auth) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.post('/api/auth/register', async (req, res) => {
    const user = await auth.register(registration.parse(req.body));
    await auth.startSession(res, user.id);
    res.status(201).json({ user });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const user = await auth.login(email, password);
    await auth.startSession(res, user.id);
    res.json({ user });
  });

  app.post('/api/auth/logout', async (req, res) => {
    await auth.endSession(req, res);
    res.status(204).end();
  });

  /** The signed-in user, or null. Not an error: the shop works without an account. */
  app.get('/api/auth/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: await auth.currentUser(req) });
  });

  app.get('/api/concerts', async (_req, res) => {
    res.json(await listConcerts(pool));
  });

  app.get('/api/concerts/:id/availability', async (req, res) => {
    const result = await getAvailability(pool, concertId.parse(req.params.id));
    // Browsers always revalidate, but a CDN may share one answer for a second.
    // Slightly old numbers are fine: only the booking transaction decides.
    res.set('Cache-Control', 'public, max-age=0, s-maxage=1');
    res.json(result);
  });

  app.get('/api/concerts/:id/tickets', async (req, res) => {
    const query = ticketQuery.parse(req.query);
    res.json(
      await listAvailableTickets(pool, concertId.parse(req.params.id), query.tier, query.after, query.limit),
    );
  });

  app.post('/api/bookings', async (req, res) => {
    const user = await auth.requireUser(req);
    const headers = bookingHeaders.parse(req.headers);
    const booking = await bookings.book({
      ...bookingBody.parse(req.body),
      userId: user.id,
      idempotencyKey: headers['idempotency-key'],
    });
    res.status(HTTP_STATUS[booking.status]).json({ booking });
  });

  app.get('/api/bookings', async (req, res) => {
    const user = await auth.requireUser(req);
    res.set('Cache-Control', 'no-store');
    res.json({ bookings: await bookings.listForUser(user.id) });
  });

  app.get('/api/bookings/:id', async (req, res) => {
    const user = await auth.requireUser(req);
    const booking = await bookings.get(z.uuid().parse(req.params.id));
    // Same answer as for a booking that does not exist, so IDs cannot be probed.
    if (booking.userId !== user.id && user.role !== 'ADMIN') {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    res.set('Cache-Control', 'no-store');
    res.json({ booking });
  });

  app.use('/api/admin', adminRoutes(pool, bookings, auth));

  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found.')));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AppError) {
      if (err.httpStatus === 503) res.set('Retry-After', '1');
      res.status(err.httpStatus).json({ error: { code: err.code, message: err.message } });
    } else if (err instanceof z.ZodError) {
      const message = err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      res.status(400).json({ error: { code: 'INVALID_REQUEST', message } });
    } else if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
      res.status(err.status).json({ error: { code: 'INVALID_REQUEST', message: 'Could not read the request body.' } });
    } else {
      console.error(err);
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong.' } });
    }
  };
  app.use(onError);
  return app;
}
