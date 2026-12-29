-- An admin can cancel a confirmed booking. It is separate from EXPIRED so that
-- reports can tell a refunded sale from a sale that never completed.
ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED', 'CANCELLED'));

-- Newest-first paging in the admin booking list, overall and per concert.
CREATE INDEX bookings_recent_idx ON bookings (created_at DESC, id DESC);
CREATE INDEX bookings_concert_idx ON bookings (concert_id, created_at DESC, id DESC);
