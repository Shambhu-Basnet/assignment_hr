import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getMyBookings, type MyBooking } from './api';
import { AuthForm } from './AuthForm';
import { EmptyState } from './EmptyState';
import { formatUsd, TIER_NAMES } from './format';
import { Facts } from './Hero';
import { LoadState, Skeleton } from './LoadState';
import { linkTo, useTitle } from './router';
import { useMe } from './session';
import { StatusBadge } from './StatusBadge';
import { TicketNumbers } from './TicketNumbers';

const NOT_BOOKED: Record<Exclude<MyBooking['status'], 'CONFIRMED'>, string> = {
  PENDING: 'Payment is still being checked. Your tickets are held.',
  FAILED: 'Payment was declined. Nothing was booked.',
  EXPIRED: 'Payment took too long, so the tickets were released. Any charge is refunded.',
  CANCELLED: 'Cancelled and refunded.',
};

export function MyBookings() {
  useTitle('My bookings');
  const me = useMe();
  const [creating, setCreating] = useState(false);
  if (me.isPending) {
    return (
      <div className="page">
        <Skeleton rows={3} />
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="signin">
        <div className="panel">
          <h1>{creating ? 'Create an account' : 'Sign in to see your bookings'}</h1>
          <AuthForm creating={creating} onSwitch={setCreating} />
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <h1>My bookings</h1>
      <BookingList />
    </div>
  );
}

function BookingList() {
  const bookings = useQuery({
    queryKey: ['my-bookings'],
    queryFn: getMyBookings,
    refetchInterval: (q) => (q.state.data?.some((b) => b.status === 'PENDING') ? 3_000 : false),
  });
  if (!bookings.data) return <LoadState query={bookings} rows={3} />;
  if (bookings.data.length === 0) {
    return (
      <EmptyState icon="ticket" title="You have no bookings yet.">
        <a className="primary" {...linkTo('/')}>
          See upcoming concerts
        </a>
      </EmptyState>
    );
  }

  // Tickets people can use come first; attempts that came to nothing go last.
  const upcoming: MyBooking[] = [];
  const past: MyBooking[] = [];
  const closed: MyBooking[] = [];
  for (const b of bookings.data) {
    if (b.status !== 'CONFIRMED' && b.status !== 'PENDING') closed.push(b);
    else if (Date.parse(b.startsAt) > Date.now()) upcoming.push(b);
    else past.push(b);
  }
  upcoming.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  return (
    <>
      <LoadState query={bookings} />
      <Group title="Upcoming" bookings={upcoming} />
      <Group title="Past" bookings={past} />
      <Group title="Cancelled or not completed" bookings={closed} />
    </>
  );
}

function Group({ title, bookings }: { title: string; bookings: MyBooking[] }) {
  if (bookings.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul className="my-bookings">
        {bookings.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
      </ul>
    </section>
  );
}

function BookingCard({ booking: b }: { booking: MyBooking }) {
  const closed = b.status !== 'CONFIRMED' && b.status !== 'PENDING';
  return (
    <li className={closed ? 'closed' : undefined}>
      <div className="booking-info">
        <h3>
          <a {...linkTo(`/concerts/${b.concertId}`)}>{b.concertName}</a>
        </h3>
        <Facts concert={b} />
      </div>
      <div className="booking-order">
        <div className="booking-top">
          <p>{b.items.map((i) => `${i.quantity} × ${TIER_NAMES[i.tier]}`).join(', ')}</p>
          <StatusBadge status={b.status} />
        </div>
        {b.status === 'CONFIRMED' ? (
          <TicketNumbers tickets={b.tickets} />
        ) : (
          <p className="muted">{NOT_BOOKED[b.status]}</p>
        )}
        <p className="booking-foot">
          <small className="muted">Reference {b.id}</small>
          <strong>{formatUsd(b.totalCents)}</strong>
        </p>
      </div>
    </li>
  );
}
