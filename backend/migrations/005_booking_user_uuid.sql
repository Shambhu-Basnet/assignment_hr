-- bookings.user_id becomes a real UUID link to users. Bookings made before accounts
-- existed belong to nobody; their demo name moves to legacy_buyer.
SET LOCAL statement_timeout = 0;

ALTER TABLE bookings ADD COLUMN legacy_buyer TEXT;
ALTER TABLE bookings ALTER COLUMN user_id DROP NOT NULL;
UPDATE bookings SET legacy_buyer = user_id, user_id = NULL
 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id::text = bookings.user_id);

ALTER TABLE bookings ALTER COLUMN user_id TYPE UUID USING user_id::uuid;
ALTER TABLE bookings ADD FOREIGN KEY (user_id) REFERENCES users(id);
-- Every booking has exactly one kind of buyer.
ALTER TABLE bookings ADD CONSTRAINT bookings_buyer_check CHECK (num_nonnulls(user_id, legacy_buyer) = 1);
