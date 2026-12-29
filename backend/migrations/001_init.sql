CREATE TABLE concerts (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name      TEXT NOT NULL,
  venue     TEXT NOT NULL,
  -- TIMESTAMPTZ is an absolute instant; the browser renders it in local time.
  starts_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE tiers (
  concert_id  INT  NOT NULL REFERENCES concerts(id),
  code        TEXT NOT NULL CHECK (code IN ('VIP', 'FRONT_ROW', 'GA')),
  price_cents INT  NOT NULL CHECK (price_cents > 0), -- integer cents, never floats
  PRIMARY KEY (concert_id, code)
);

CREATE TABLE bookings (
  id              UUID PRIMARY KEY,
  user_id         TEXT NOT NULL,
  concert_id      INT  NOT NULL REFERENCES concerts(id),
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  total_cents     INT  NOT NULL CHECK (total_cents > 0),
  idempotency_key TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  hold_expires_at TIMESTAMPTZ NOT NULL,
  -- Set in the same transaction that expires a booking, so that a crash
  -- before the provider is called cannot lose the refund.
  refund_due      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Makes retries and double-clicks safe, even when they arrive in parallel.
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX bookings_pending_idx ON bookings (hold_expires_at) WHERE status = 'PENDING';
CREATE INDEX bookings_refund_due_idx ON bookings (id) WHERE refund_due;

-- What was ordered and the price at that moment. Kept even if the booking fails.
CREATE TABLE booking_items (
  booking_id       UUID NOT NULL REFERENCES bookings(id),
  tier             TEXT NOT NULL,
  quantity         INT  NOT NULL CHECK (quantity > 0),
  unit_price_cents INT  NOT NULL,
  PRIMARY KEY (booking_id, tier)
);

-- One row per physical ticket. A row has a single booking_id, so the schema
-- itself cannot represent one ticket belonging to two bookings.
CREATE TABLE tickets (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  concert_id      INT  NOT NULL,
  tier            TEXT NOT NULL,
  number          INT  NOT NULL,
  status          TEXT NOT NULL DEFAULT 'AVAILABLE'
                  CHECK (status IN ('AVAILABLE', 'HELD', 'BOOKED')),
  booking_id      UUID REFERENCES bookings(id),
  hold_expires_at TIMESTAMPTZ,
  FOREIGN KEY (concert_id, tier) REFERENCES tiers (concert_id, code),
  UNIQUE (concert_id, tier, number),
  -- Reject half-updated rows, whatever the application does.
  CHECK (
    (status = 'AVAILABLE' AND booking_id IS NULL     AND hold_expires_at IS NULL) OR
    (status = 'HELD'      AND booking_id IS NOT NULL AND hold_expires_at IS NOT NULL) OR
    (status = 'BOOKED'    AND booking_id IS NOT NULL AND hold_expires_at IS NULL)
  )
);
-- Partial index: shrinks as tickets sell, so the search stays fast near sell-out.
CREATE INDEX tickets_unsold_idx ON tickets (concert_id, tier, number) WHERE status <> 'BOOKED';
CREATE INDEX tickets_booking_idx ON tickets (booking_id) WHERE booking_id IS NOT NULL;
