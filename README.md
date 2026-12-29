# Concert Ticket Booking

React + TypeScript frontend, Node.js + TypeScript (Express) backend, Postgres.
Buyers pick quantities of VIP ($100), Front Row ($50) or GA ($10) tickets, and no ticket can be sold twice.

## Run it

**With Docker:**

```bash
docker compose up --build
```

Open http://localhost:8080 for the shop and http://localhost:8080/admin for the admin pages (demo account: `admin@example.com`, password `admin`). The database is migrated and filled with two demo concerts on first start.

**Without Docker** (Node 22+ and Postgres 16):

```bash
createdb -h localhost -U postgres tickets  # expects postgres/postgres on localhost:5432; or set DATABASE_URL
cd backend  && npm install && npm run dev  # http://localhost:4000
cd frontend && npm install && npm run dev  # http://localhost:5173 (second terminal)
```

**Tests** need a running Postgres (`docker compose up -d db` is enough). They create their own `tickets_test` database:

```bash
cd backend && npm install && npm test
```

**Things to try**

- Open two browser windows on "Paper Lanterns", which has only 3 VIP tickets, and buy them all in one.
- Sign in at `/admin`, add a concert, then cancel a booking and watch its tickets go back on sale.
- Set "Simulated payment" to "Is declined" and watch the tickets become available again.

## Architecture

```
React app ──/api──> Express API (stateless, any number) ──> Postgres (source of truth)
                          │
                          └──> Payment provider (simulated)
```

| Endpoint | Purpose |
|---|---|
| `GET /api/concerts` | List concerts |
| `GET /api/concerts/:id/availability` | Price and remaining quantity per tier |
| `GET /api/concerts/:id/tickets?tier=VIP&after=0` | Individual available tickets, paged |
| `POST /api/auth/register`, `/login`, `/logout` | Create an account, sign in, sign out |
| `GET /api/auth/me` | The signed-in user, or `null` |
| `POST /api/bookings` | Book. Needs a session and an `Idempotency-Key` header |
| `GET /api/bookings` | The signed-in buyer's own bookings |
| `GET /api/bookings/:id` | Booking status |

Booking endpoints need a signed-in user, and buyers can only read their own bookings. Admin endpoints need a user with the `ADMIN` role:

| Endpoint | Purpose |
|---|---|
| `GET /api/admin/overview` | Revenue and sales totals |
| `GET, POST /api/admin/concerts` | List concerts with sales, or add one |
| `PUT, DELETE /api/admin/concerts/:id` | Edit a concert, or delete one that has no bookings |
| `GET /api/admin/bookings` | Search and filter bookings, paged |
| `POST /api/admin/bookings/:id/cancel` | Refund a confirmed booking and release its tickets |

### Authentication

The code is in [`backend/src/auth.ts`](backend/src/auth.ts).

- **Passwords** are hashed with scrypt and a random salt per user.
- **Sessions** last 7 days. The browser holds a random token in an `HttpOnly`, `SameSite=Lax` cookie, and the database stores only its hash. Signing out deletes the session on the server.
- **Sign-in attempts** are limited to 10 per email in 15 minutes, counted in Postgres so the limit holds across servers.
- **The admin account** is created at startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Changing the password and restarting ends its sessions. Changing the email creates a second admin and leaves the first one. To promote another user, run `UPDATE users SET role = 'ADMIN' WHERE email = '…'`.

**Before going public:** set `ADMIN_PASSWORD` (Docker Compose and local development fall back to `admin`) and, once the site uses HTTPS, `COOKIE_SECURE=true`.

**Admin rules:** capacity can grow but not shrink, since tickets may already be sold. A price change never affects existing bookings. The shop sends the total the buyer saw, and the API answers 409 instead of charging a different amount.

`POST /api/bookings` returns:

| Status | Meaning |
|---|---|
| 201 | Confirmed |
| 202 | Payment result not known yet; poll the booking |
| 402 | Payment declined, tickets released |
| 409 | Not enough tickets, the price changed, the hold expired during payment, or the booking was cancelled |
| 422 | Idempotency key already used for a different order |
| 503 | Too much contention; nothing was booked, safe to retry |

## How double-booking is prevented

The code is in [`backend/src/bookings.ts`](backend/src/bookings.ts). A booking has three steps:

1. **Hold** (transaction 1): lock free ticket rows, mark them `HELD` with an expiry.
2. **Pay** (no transaction): call the payment provider.
3. **Confirm** (transaction 2): change `HELD` to `BOOKED`, only if we still own every ticket.

Several things protect each ticket:

- **One row per ticket, with one `booking_id` column.** The schema cannot represent a ticket with two owners.
- **`SELECT … FOR UPDATE SKIP LOCKED`.** `FOR UPDATE` gives one transaction exclusive use of the rows it picks. `SKIP LOCKED` makes other buyers take the next free tickets instead of queueing. Nobody waits for ticket locks during a hold, so mixed-tier orders cannot deadlock.
- **Ownership check at confirm.** If payment took longer than the hold, another buyer may have the tickets. We then confirm nothing and refund.
- **`CHECK` constraints** reject inconsistent rows even if the application has a bug.

An order is all-or-nothing: if one tier is short, the transaction rolls back every tier.

### Race conditions covered

| Situation | Result |
|---|---|
| Two buyers want the last ticket | One locks it; the other gets 409, or 503 while the first is still in its transaction |
| Double-click, or a retry after a timeout | Unique `(user_id, idempotency_key)`: the same booking is returned, no second charge |
| Server crashes after holding | The hold expires and the tickets can be bought again, with no cleanup job needed |
| Payment provider times out | The booking stays `PENDING`; the sweeper later cancels the payment and expires it |
| Refund fails | `refund_due` was saved in the database, so the sweeper retries |

### Alternatives considered

| Option | Why not |
|---|---|
| Counter per tier (`available = available - n WHERE available >= n`) | Correct and simple, but every buyer of a tier queues on one row, and it does not identify individual tickets |
| `FOR UPDATE` without `SKIP LOCKED` | Correct, but all buyers wait for the same first rows |
| `SERIALIZABLE` isolation | Correct, but causes many aborts and retries when demand is highest |
| Redis lock | One more system that can fail, and Postgres must still enforce the rule |

**The cost of `SKIP LOCKED`:** near sell-out, a buyer can find too few *unlocked* tickets although enough are unsold. The code detects this with a plain count, retries with a short random delay, and finally returns 503 rather than wrongly claiming "sold out". It also does not guarantee first-come-first-served order.

## Tests

The tests use real Postgres, and two API servers with separate connection pools, because locking cannot be shown with mocks or a single process. They cover 200 parallel buyers for 50 tickets, mixed-tier orders in opposite orders, parallel duplicate requests, declined and timed-out payments, expired holds, and failed refunds.

To see that they do detect the problem, remove `FOR UPDATE SKIP LOCKED` from `bookings.ts`: both parallel-buyer tests fail.

## Non-functional requirements (design discussion)

Nothing in this section is implemented unless it says so. The numbers are estimates.

### Availability: 99.99%

This allows about 52 minutes of downtime a year, so failover must be automatic.

- **API:** stateless servers in at least three availability zones behind a load balancer, with health checks and rolling deploys. *(Implemented: stateless servers, health endpoint, graceful shutdown.)*
- **Database:** a primary with a synchronous standby in another zone and automatic failover. Synchronous, because losing a confirmed booking is worse than a few milliseconds of latency.
- **Region loss:** an asynchronous replica in a second region. Promoting it could lose the last moments of data, so bookings would be reconciled against the payment provider first.
- **Degraded mode:** if booking is down, the catalogue is still served from the CDN. If payment is down, stop taking orders early instead of holding tickets that cannot be paid for.
- **Changes:** backwards-compatible migrations and canary releases, as deployments are a common cause of outages.

### Scale: 1M daily users, 50k concurrent

- **Reads:** 50k users refreshing every 5 seconds is about 10k requests/s. The availability response allows a CDN to share it for one second *(header implemented)*, so the origin sees roughly one request per second per concert and CDN location. The count could later become a cached summary.
- **Writes:** if all 50k users booked within one minute, that is about 830 bookings/s, each with two short transactions. This is a plausible load for one well-sized Postgres primary with PgBouncer in front, but it must be load tested.
- **Large on-sales:** a virtual waiting room admits buyers at a rate the database can handle. This protects the system better than adding servers.
- **Growth:** concerts are independent, so `concert_id` is a natural partition or shard key.

Slightly stale availability is acceptable, because only the booking transaction decides who gets a ticket.

### Performance: booking p95 < 500 ms

Example budget: 200 ms for a distant user's network round trip, 50 ms for the API and database, and the rest as margin.

- Transactions are short and never include the payment call. *(Implemented)*
- A partial index on unsold tickets keeps the search small as a concert sells out. *(Implemented)*
- TLS ends at the edge, and traffic uses the cloud provider's network to the home region.
- Real payment providers can take more than a second. In production, `POST /bookings` would return as soon as the tickets are held, and payment would finish asynchronously through webhooks. The 202 status and polling in this project already support that. The 500 ms target then applies to the hold.

As a local check, 500 bookings from 50 parallel clients on a 2-core machine had a p95 of about 320 ms, including 100 ms of simulated payment. Client, API and database shared that machine, so this is not a capacity figure.

### Global users

- Static files and availability come from a CDN near the user.
- **Each concert has one home region for writes**, ideally near the venue. Accepting writes in several regions would need either cross-region consensus on every booking or a way to resolve conflicts, and a conflict here is a double-booking.
- Times are stored as absolute instants and shown in the user's time zone. Prices are integer cents in USD. *(Implemented)*

## Assumptions

- Buyers choose a tier and quantity, not a specific seat. For seat selection, the same hold would lock chosen ticket IDs, using `NOWAIT` to answer "just taken" at once.
- At most 10 tickets per tier in one order. There is no limit per person.
- Emails are not verified and there is no password reset, because the project sends no email.
- The sign-in limit is per email, so someone could deliberately lock an account out for 15 minutes.
- Bookings made before accounts existed keep their demo user names in `legacy_buyer` and belong to no account.
- The simulated payment provider keeps its state in memory, so it forgets charges on restart.
- GA tickets are numbered like the others, which keeps one code path for all tiers.

## With more time

- Asynchronous payment with webhooks
- Metrics and tracing: hold failures, 503 rate, expired holds, booking p95
- Email verification, password reset, managing admins in the UI, and an audit log
- Rate limiting, bot protection and per-person ticket limits
- Live availability with server-sent events instead of polling
- A load test at the target scale, and automated browser tests
