export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tickets',
  // Production has no default password: without one, the admin API stays closed.
  adminPassword:
    process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? undefined : 'admin'),
  poolSize: Number(process.env.DB_POOL_SIZE ?? 20),
  holdSeconds: Number(process.env.HOLD_SECONDS ?? 120),
  sweepIntervalMs: Number(process.env.SWEEP_INTERVAL_MS ?? 10_000),
};
