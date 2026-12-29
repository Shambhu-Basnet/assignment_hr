import { createApp } from './app.js';
import { AdminAuth } from './auth.js';
import { BookingService } from './bookings.js';
import { config } from './config.js';
import { createPool, migrate } from './db.js';
import { SimulatedPayments } from './payments.js';
import { seedIfEmpty } from './seed.js';

const pool = createPool(config.databaseUrl, config.poolSize);
await migrate(pool);
await seedIfEmpty(pool);

const bookings = new BookingService(pool, new SimulatedPayments(), config.holdSeconds);
const server = createApp(pool, bookings, new AdminAuth(config.adminPassword)).listen(config.port, (err?: Error) => {
  if (err) throw err;
  console.log(`API listening on http://localhost:${config.port}`);
});

const sweeper = setInterval(() => {
  bookings.sweep().catch((err) => console.error('Sweep failed', err));
}, config.sweepIntervalMs);

// On deploy, finish requests in progress before exiting.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    clearInterval(sweeper);
    server.close(() => void pool.end().then(() => process.exit(0)));
  });
}
