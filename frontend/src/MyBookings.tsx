import { useQuery } from '@tanstack/react-query';
import { getMyBookings, type MyBooking } from './api';
import { AuthForm } from './AuthForm';
import { formatDate, formatUsd, ticketLabel, TIER_NAMES } from './format';
import { posterStyle } from './PosterArt';
import { linkTo } from './router';
import { useMe } from './session';

const NOT_BOOKED: Record<Exclude<MyBooking['status'], 'CONFIRMED'>, string> = {
  PENDING: 'Payment is still being checked. Your tickets are held.',
  FAILED: 'Payment was declined. Nothing was booked.',
  EXPIRED: 'Payment took too long, so the tickets were released. Any charge is refunded.',
  CANCELLED: 'Cancelled and refunded.',
};

export function MyBookings() {
  const me = useMe();
  if (me.isPending) return <main>Loading…</main>;
  if (!me.data) {
    return (
      <main className="signin">
        <div className="panel">
          <h1>Sign in to see your bookings</h1>
          <AuthForm />
        </div>
      </main>
    );
  }
  return (
    <main>
      <h1>My bookings</h1>
      <BookingList />
    </main>
  );
}

function BookingList() {
  const bookings = useQuery({
    queryKey: ['my-bookings'],
    queryFn: getMyBookings,
    refetchInterval: (q) => (q.state.data?.some((b) => b.status === 'PENDING') ? 3_000 : false),
  });
  if (bookings.isPending) return <p className="lead">Loading…</p>;
  if (!bookings.data) {
    return (
      <p role="alert" className="notice bad">
        {bookings.error.message} <button onClick={() => bookings.refetch()}>Try again</button>
      </p>
    );
  }
  if (bookings.data.length === 0) {
    return (
      <p className="lead">
        You have no bookings yet. <a {...linkTo('/')}>See upcoming concerts</a>
      </p>
    );
  }
  return (
    <ul className="my-bookings">
      {bookings.data.map((b) => (
        <li
          key={b.id}
          style={posterStyle(b.concertId)}
          className={b.status === 'CONFIRMED' ? 'booked' : ''}
        >
          <div>
            <h2>{b.concertName}</h2>
            <p>
              {b.venue}
              <br />
              <time dateTime={b.startsAt}>{formatDate(b.startsAt)}</time>
            </p>
          </div>
          <div>
            <p>
              <strong>{formatUsd(b.totalCents)}</strong>{' '}
              {b.items.map((i) => `${i.quantity} × ${TIER_NAMES[i.tier]}`).join(', ')}
            </p>
            {b.status === 'CONFIRMED' ? (
              <ul className="numbers">
                {b.tickets.map((t) => (
                  <li key={`${t.tier}-${t.number}`}>{ticketLabel(t.tier, t.number)}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{NOT_BOOKED[b.status]}</p>
            )}
            <small className="muted">Reference {b.id}</small>
          </div>
        </li>
      ))}
    </ul>
  );
}
