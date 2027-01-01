import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ApiError,
  createBooking,
  getAvailability,
  getBooking,
  UncertainError,
  type Booking,
  type BookingStatus,
  type Order,
  type Tier,
} from './api';
import { AuthDialog } from './AuthForm';
import { EmptyState } from './EmptyState';
import { formatUsd, TIER_NAMES } from './format';
import { LoadState } from './LoadState';
import { Notice } from './Notice';
import { linkTo } from './router';
import { noticeSignedOut, useMe } from './session';
import { TicketNumbers } from './TicketNumbers';
import { TierRow } from './TierRow';

const MAX_PER_TIER = 10;

export function BookingPanel({ concertId }: { concertId: string }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const [signingIn, setSigningIn] = useState(false);
  const [quantities, setQuantities] = useState<Partial<Record<Tier, number>>>({});
  const [simulatePayment, setSimulatePayment] = useState<Order['simulatePayment']>('success');

  // One key per booking attempt. It is kept only while the outcome is unknown, so
  // pressing the button again after a lost connection cannot book twice.
  const attemptKey = useRef<string | null>(null);
  const orderRef = useRef<HTMLElement>(null);

  const availability = useQuery({
    queryKey: ['availability', concertId],
    queryFn: () => getAvailability(concertId),
    refetchInterval: 5_000,
  });
  const tiers = availability.data?.tiers ?? [];

  const booking = useMutation({
    mutationFn: (order: Order) => {
      attemptKey.current ??= crypto.randomUUID();
      return createBooking(order, attemptKey.current);
    },
    onSuccess: (result) => {
      attemptKey.current = null;
      if (result.status === 'CONFIRMED' || result.status === 'PENDING') setQuantities({});
    },
    onError: (error) => {
      noticeSignedOut(error);
      if (error instanceof ApiError) attemptKey.current = null;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['availability', concertId] });
      void queryClient.invalidateQueries({ queryKey: ['tickets', concertId] });
      void queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
    },
  });

  // Any change makes it a different order, which needs a new key.
  function edit(change: () => void) {
    attemptKey.current = null;
    booking.reset();
    change();
  }

  const lines = tiers
    .map((t) => ({ ...t, quantity: quantities[t.tier] ?? 0 }))
    .filter((t) => t.quantity > 0);
  const total = lines.reduce((sum, l) => sum + l.quantity * l.priceCents, 0);
  const ticketCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const short = lines.filter((l) => l.quantity > l.available);
  const uncertain = booking.error instanceof UncertainError;
  // After a lost connection, tickets may look sold out because we bought them.
  const canBook = lines.length > 0 && !booking.isPending && (short.length === 0 || uncertain);

  if (!availability.data) return <LoadState query={availability} rows={3} />;

  // Tiers this concert never offered are left out; sold-out tiers stay visible.
  const offered = tiers.filter((t) => t.capacity > 0);
  // These two clear the order, so the result takes its place. Others keep it for a retry.
  const placed = booking.data?.status === 'CONFIRMED' || booking.data?.status === 'PENDING';

  return (
    <div className="layout">
      <section className="tiers" aria-labelledby="tiers-title">
        <h2 id="tiers-title">Choose your tickets</h2>
        <p className="muted">Up to {MAX_PER_TIER} of each type per order.</p>
        {availability.isError && (
          <Notice tone="warn" alert>
            Connection lost. These numbers may be out of date.
          </Notice>
        )}
        <div className="panel tier-list">
          {offered.map((t) => (
            <TierRow
              key={t.tier}
              concertId={concertId}
              tier={t}
              max={Math.min(MAX_PER_TIER, t.available)}
              quantity={quantities[t.tier] ?? 0}
              disabled={booking.isPending}
              onChange={(n) => edit(() => setQuantities((q) => ({ ...q, [t.tier]: n })))}
            />
          ))}
        </div>
        {/* Phones only: the order is below the fold there, so keep the total in view. */}
        {lines.length > 0 && (
          <div className="order-bar">
            <p>
              {ticketCount} {ticketCount === 1 ? 'ticket' : 'tickets'}
              <strong>{formatUsd(total)}</strong>
            </p>
            <button
              className="primary"
              onClick={() => orderRef.current?.scrollIntoView({ block: 'start' })}
            >
              Review order
            </button>
          </div>
        )}
      </section>

      <aside ref={orderRef} className="panel order" aria-label="Your order">
        {placed && booking.data ? (
          <Placed initial={booking.data} onRestart={() => booking.reset()} />
        ) : (
          <>
            <h2>Your order</h2>
            {lines.length === 0 ? (
              <EmptyState icon="ticket" title="Add tickets to see your total." />
            ) : (
              <>
                <ul className="lines">
                  {lines.map((l) => (
                    <li key={l.tier}>
                      <span>
                        {l.quantity} × {TIER_NAMES[l.tier]}
                      </span>
                      <span>{formatUsd(l.quantity * l.priceCents)}</span>
                    </li>
                  ))}
                </ul>
                <p className="total">
                  <span>Total (USD)</span>
                  <span>{formatUsd(total)}</span>
                </p>

                <label className="demo">
                  Simulated payment (demo)
                  <select
                    value={simulatePayment}
                    disabled={booking.isPending}
                    onChange={(e) =>
                      edit(() => setSimulatePayment(e.target.value as Order['simulatePayment']))
                    }
                  >
                    <option value="success">Succeeds</option>
                    <option value="failure">Is declined</option>
                  </select>
                </label>
              </>
            )}

            {/* Above the button, so the reason is read before trying again. */}
            <div aria-live="polite">
              {!uncertain &&
                short.map((l) => (
                  <Notice key={l.tier} tone="bad">
                    {l.available === 0
                      ? `${TIER_NAMES[l.tier]} has just sold out. Remove it to continue.`
                      : `Only ${l.available} ${TIER_NAMES[l.tier]} left. Reduce the quantity to continue.`}
                  </Notice>
                ))}
              {uncertain && (
                <Notice tone="warn">
                  The connection dropped before we got an answer. Try again: you will not be charged
                  twice.
                </Notice>
              )}
              {booking.error instanceof ApiError && (
                <Notice tone="bad">{booking.error.message}</Notice>
              )}
              {booking.data && (
                <Notice tone="bad">
                  {NOT_BOOKED[booking.data.status]} Your order is still here to try again.
                </Notice>
              )}
            </div>

            {lines.length > 0 && (
              <button
                className="primary large"
                disabled={!canBook}
                aria-busy={booking.isPending}
                onClick={() => {
                  // Signing in happens on top of the page, so the chosen tickets are kept.
                  if (!me.data) return setSigningIn(true);
                  booking.mutate({
                    concertId,
                    items: lines.map(({ tier, quantity }) => ({ tier, quantity })),
                    expectedTotalCents: total,
                    simulatePayment,
                  });
                }}
              >
                {booking.isPending
                  ? 'Booking…'
                  : uncertain
                    ? 'Try again'
                    : me.data
                      ? `Pay ${formatUsd(total)}`
                      : 'Sign in to book'}
              </button>
            )}
          </>
        )}
      </aside>
      {signingIn && <AuthDialog title="Sign in to book" onClose={() => setSigningIn(false)} />}
    </div>
  );
}

const NOT_BOOKED: Record<BookingStatus, string> = {
  CONFIRMED: '',
  PENDING: '',
  FAILED: 'Your payment was declined, so nothing was booked.',
  CANCELLED: 'This booking was cancelled and refunded.',
  EXPIRED: 'Payment took too long and your tickets were released. Any charge will be refunded.',
};

/** What became of an order that was accepted. */
function Placed({ initial, onRestart }: { initial: Booking; onRestart: () => void }) {
  // Only an unresolved payment needs polling.
  const { data: booking } = useQuery({
    queryKey: ['booking', initial.id],
    queryFn: () => getBooking(initial.id),
    initialData: initial,
    enabled: initial.status === 'PENDING',
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 2_000 : false),
  });

  switch (booking.status) {
    case 'CONFIRMED':
      return (
        <Outcome key="confirmed" title="You’re going!">
          <p>
            You paid <strong>{formatUsd(booking.totalCents)}</strong>. Your tickets:
          </p>
          <div className="confirmed">
            <TicketNumbers tickets={booking.tickets} />
            <small>Reference {booking.id}</small>
          </div>
          <a className="primary large" {...linkTo('/bookings')}>
            View my bookings
          </a>
          <button className="secondary" onClick={onRestart}>
            Book more tickets
          </button>
        </Outcome>
      );
    case 'PENDING':
      return (
        <Outcome key="pending" title="Checking your payment">
          <Notice>
            Your tickets are held. This page updates by itself, and you can also follow the booking
            under My bookings.
          </Notice>
          <a className="secondary" {...linkTo('/bookings')}>
            View my bookings
          </a>
        </Outcome>
      );
    default:
      return (
        <Outcome key="failed" title="Not booked">
          <Notice tone="bad">{NOT_BOOKED[booking.status]}</Notice>
          <button className="primary" onClick={onRestart}>
            Start a new order
          </button>
        </Outcome>
      );
  }
}

/** Replaces the button that had focus, so it takes the focus and comes into view. */
function Outcome({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="outcome">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </div>
  );
}
