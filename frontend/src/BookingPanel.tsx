import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  ApiError,
  createBooking,
  getAvailability,
  getBooking,
  UncertainError,
  type Booking,
  type Order,
  type Tier,
} from './api';
import { formatUsd, ticketLabel, TIER_NAMES } from './format';
import { AuthForm } from './AuthForm';
import { Dialog } from './Dialog';
import { noticeSignedOut, useMe } from './session';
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

  if (availability.isPending) {
    return (
      <div aria-busy="true">
        <p className="visually-hidden" role="status">
          Loading tickets…
        </p>
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
        <div className="skeleton skeleton-row" />
      </div>
    );
  }
  if (!availability.data) {
    return (
      <p role="alert" className="notice bad">
        Could not load tickets. <button onClick={() => availability.refetch()}>Try again</button>
      </p>
    );
  }

  // Tiers this concert never offered are left out; sold-out tiers stay visible.
  const offered = tiers.filter((t) => t.capacity > 0);

  return (
    <div className="layout">
      <section className="tiers" aria-label="Ticket tiers">
        {availability.isError && (
          <p className="notice bad">Connection lost. These numbers may be out of date.</p>
        )}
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
        {/* Phones only: the order is below the fold there, so keep the total in view. */}
        {lines.length > 0 && (
          <div className="order-bar">
            <p>
              {ticketCount} {ticketCount === 1 ? 'ticket' : 'tickets'}
              <strong>{formatUsd(total)}</strong>
            </p>
            <button
              className="cta"
              onClick={() => orderRef.current?.scrollIntoView({ block: 'start' })}
            >
              Review order
            </button>
          </div>
        )}
      </section>

      <aside ref={orderRef} className="order" aria-label="Your order">
        <h2>Your order</h2>
        {lines.length === 0 ? (
          <p className="muted">Add tickets to see your total.</p>
        ) : (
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
        )}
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

        {!uncertain &&
          short.map((l) => (
            <p key={l.tier} className="notice bad">
              Only {l.available} {TIER_NAMES[l.tier]} left. Reduce the quantity to continue.
            </p>
          ))}

        <button
          className="cta"
          disabled={!canBook}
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
              : total > 0 && !me.data
                ? 'Sign in to book'
                : total > 0
                  ? `Pay ${formatUsd(total)}`
                  : 'Book tickets'}
        </button>

        <div aria-live="polite">
          {uncertain && (
            <p className="notice bad">
              The connection dropped before we got an answer. Try again: you will not be charged
              twice.
            </p>
          )}
          {booking.error instanceof ApiError && (
            <p className="notice bad">{booking.error.message}</p>
          )}
          {booking.data && <Result initial={booking.data} />}
        </div>
      </aside>
      {signingIn && (
        <Dialog title="Sign in to book" onClose={() => setSigningIn(false)}>
          <AuthForm onDone={() => setSigningIn(false)} />
        </Dialog>
      )}
    </div>
  );
}

function Result({ initial }: { initial: Booking }) {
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
        <div className="confirmed">
          <strong>You’re going. You paid {formatUsd(booking.totalCents)}.</strong>
          <ul className="numbers">
            {booking.tickets.map((t) => (
              <li key={`${t.tier}-${t.number}`}>{ticketLabel(t.tier, t.number)}</li>
            ))}
          </ul>
          <small>Reference {booking.id}</small>
        </div>
      );
    case 'PENDING':
      return <p className="notice">Your payment is still being checked. Your tickets are held.</p>;
    case 'FAILED':
      return (
        <p className="notice bad">
          Your payment was declined, so nothing was booked. Your order is still here to try again.
        </p>
      );
    case 'CANCELLED':
      return <p className="notice bad">This booking was cancelled and refunded.</p>;
    case 'EXPIRED':
      return (
        <p className="notice bad">
          Payment took too long and your tickets were released. Any charge will be refunded.
        </p>
      );
  }
}
