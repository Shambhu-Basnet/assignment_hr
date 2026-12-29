-- Gives concerts, tickets and login_attempts UUID keys, as bookings and users already
-- have. Existing rows keep all their links. ALTER COLUMN ... TYPE rebuilds the indexes
-- and unique constraints that use a column, so only the foreign keys are redone here.
SET LOCAL statement_timeout = 0; -- rewriting a large tickets table can be slow

ALTER TABLE tickets  DROP CONSTRAINT tickets_concert_id_tier_fkey;
ALTER TABLE tiers    DROP CONSTRAINT tiers_concert_id_fkey;
ALTER TABLE bookings DROP CONSTRAINT bookings_concert_id_fkey;

-- Counts concerts in creation order. The shop picks each concert's artwork from it.
ALTER TABLE concerts ADD COLUMN poster_no INT;
UPDATE concerts SET poster_no = id;
ALTER TABLE concerts ALTER COLUMN poster_no SET NOT NULL;
ALTER TABLE concerts ALTER COLUMN poster_no ADD GENERATED ALWAYS AS IDENTITY;
SELECT setval(pg_get_serial_sequence('concerts', 'poster_no'),
              COALESCE(max(poster_no), 0) + 1, false) FROM concerts;

CREATE TEMP TABLE concert_ids ON COMMIT DROP AS
  SELECT id AS old_id, gen_random_uuid() AS new_id FROM concerts;
CREATE FUNCTION pg_temp.concert_uuid(INT) RETURNS UUID LANGUAGE sql STABLE
  AS 'SELECT new_id FROM pg_temp.concert_ids WHERE old_id = $1';

ALTER TABLE concerts ALTER COLUMN id DROP IDENTITY;
ALTER TABLE concerts ALTER COLUMN id TYPE UUID USING pg_temp.concert_uuid(id);
ALTER TABLE concerts ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE tiers    ALTER COLUMN concert_id TYPE UUID USING pg_temp.concert_uuid(concert_id);
ALTER TABLE bookings ALTER COLUMN concert_id TYPE UUID USING pg_temp.concert_uuid(concert_id);

ALTER TABLE tickets ALTER COLUMN id DROP IDENTITY;
ALTER TABLE tickets
  ALTER COLUMN id TYPE UUID USING gen_random_uuid(),
  ALTER COLUMN concert_id TYPE UUID USING pg_temp.concert_uuid(concert_id);
ALTER TABLE tickets ALTER COLUMN id SET DEFAULT gen_random_uuid();

ALTER TABLE login_attempts ALTER COLUMN id DROP IDENTITY;
ALTER TABLE login_attempts ALTER COLUMN id TYPE UUID USING gen_random_uuid();
ALTER TABLE login_attempts ALTER COLUMN id SET DEFAULT gen_random_uuid();

ALTER TABLE tiers    ADD FOREIGN KEY (concert_id) REFERENCES concerts(id);
ALTER TABLE bookings ADD FOREIGN KEY (concert_id) REFERENCES concerts(id);
ALTER TABLE tickets  ADD FOREIGN KEY (concert_id, tier) REFERENCES tiers (concert_id, code);
