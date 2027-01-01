import { useQuery } from '@tanstack/react-query';
import { formatCount, formatUsd, TIER_NAMES } from '../format';
import { linkTo } from '../router';
import { getAdminConcerts, getBookings, getOverview } from './api';
import { BookingsTable } from './Bookings';
import { EmptyState } from '../EmptyState';
import { LoadState } from '../LoadState';
import { Notice } from '../Notice';

export function Overview() {
  const overview = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: getOverview,
    refetchInterval: 10_000,
  });
  const concerts = useQuery({
    queryKey: ['admin', 'concerts'],
    queryFn: getAdminConcerts,
    refetchInterval: 10_000,
  });
  const recent = useQuery({
    queryKey: ['admin', 'bookings', 'recent'],
    queryFn: () => getBookings({ limit: '5' }),
    refetchInterval: 10_000,
  });
  const o = overview.data;

  return (
    <>
      <h1>Overview</h1>
      <LoadState query={overview} />
      {o && (
        <>
          <dl className="stats">
            <Stat label="Revenue" value={formatUsd(o.revenueCents)} />
            <Stat
              label="Tickets sold"
              value={formatCount(o.ticketsSold)}
              note={`of ${formatCount(o.ticketsTotal)}`}
            />
            <Stat label="Confirmed bookings" value={formatCount(o.confirmedBookings)} />
            <Stat label="Cancelled bookings" value={formatCount(o.cancelledBookings)} />
          </dl>
          {o.refundsDue > 0 && (
            <Notice tone="warn">
              Refunds still being processed: {formatCount(o.refundsDue)}. They are retried
              automatically.
            </Notice>
          )}
        </>
      )}

      <section>
        <h2>Tickets sold by concert</h2>
        <LoadState query={concerts} />
        {concerts.data?.length === 0 && (
          <EmptyState icon="music" title="No concerts yet.">
            <a className="primary" {...linkTo('/admin/concerts')}>
              Go to concerts
            </a>
          </EmptyState>
        )}
        <div className="sales">
          {concerts.data?.map((c) => (
            <article key={c.id} className="panel">
              <header>
                <h3>{c.name}</h3>
                <span>{formatUsd(c.revenueCents)}</span>
              </header>
              {c.tiers
                .filter((t) => t.capacity > 0)
                .map((t) => (
                  <div key={t.tier} className="sale">
                    <span>{TIER_NAMES[t.tier]}</span>
                    <div
                      className="meter"
                      role="meter"
                      aria-label={`${TIER_NAMES[t.tier]} tickets sold`}
                      aria-valuemin={0}
                      aria-valuemax={t.capacity}
                      aria-valuenow={t.sold}
                    >
                      <div style={{ width: `${(t.sold / t.capacity) * 100}%` }} />
                    </div>
                    <span className="num">
                      {formatCount(t.sold)} of {formatCount(t.capacity)}
                    </span>
                  </div>
                ))}
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="heading">
          <h2>Latest bookings</h2>
          <a {...linkTo('/admin/bookings')}>All bookings</a>
        </div>
        <LoadState query={recent} rows={2} />
        {recent.data && <BookingsTable bookings={recent.data.bookings} empty="No bookings yet." />}
      </section>
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value} {note && <small>{note}</small>}
      </dd>
    </div>
  );
}
