import { createApp } from './app.js';
import { Auth } from './auth.js';
import { BookingService } from './bookings.js';
import { config } from './config.js';
import { createPool, migrate } from './db.js';
import { SimulatedPayments } from './payments.js';
import { seedIfEmpty } from './seed.js';

const pool = createPool(config.databaseUrl, config.poolSize);
await migrate(pool);
await seedIfEmpty(pool);

const auth = new Auth(pool, config.secureCookies);
if (config.adminPassword) await auth.ensureAdmin(config.adminEmail, config.adminPassword);

const bookings = new BookingService(pool, new SimulatedPayments(), config.holdSeconds);
const server = createApp(pool, bookings, auth).listen(config.port, (err?: Error) => {
  if (err) throw err;
  console.log(`API listening on http://localhost:${config.port}`);
});

const sweeper = setInterval(() => {
  bookings.sweep().catch((err) => console.error('Sweep failed', err));
  auth.sweep().catch((err) => console.error('Session sweep failed', err));
}, config.sweepIntervalMs);

// On deploy, finish requests in progress before exiting.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    clearInterval(sweeper);
    server.close(() => void pool.end().then(() => process.exit(0)));
  });
}
