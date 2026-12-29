import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { BookingStatus } from '../api';
import { formatShortDate, formatUsd, TIER_NAMES } from '../format';
import { cancelBooking, getAdminConcerts, getBookings, type AdminBooking } from './api';
import { ConfirmDialog } from './Dialog';
import { LoadState } from './LoadState';

const STATUS: Record<BookingStatus, string> = {
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  FAILED: 'Declined',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

export function Bookings() {
  const [concertId, setConcertId] = useState('');
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [cancelling, setCancelling] = useState<AdminBooking | null>(null);

  // Search once typing pauses, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const concerts = useQuery({ queryKey: ['admin', 'concerts'], queryFn: getAdminConcerts });
  const bookings = useInfiniteQuery({
    queryKey: ['admin', 'bookings', { concertId, status, search }],
    queryFn: ({ pageParam }) => getBookings({ concertId, status, search, after: pageParam }),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextAfter,
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <h1>Bookings</h1>
      <div className="filters">
        <label className="field">
          Search
          <input
            type="search"
            placeholder="Reference or buyer"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="field">
          Concert
          <select value={concertId} onChange={(e) => setConcertId(e.target.value)}>
            <option value="">All concerts</option>
            {concerts.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <LoadState query={bookings} />
      {bookings.data && (
        <BookingsTable
          bookings={bookings.data.pages.flatMap((p) => p.bookings)}
          empty={
            concertId || status || search ? 'No bookings match these filters.' : 'No bookings yet.'
          }
          onCancel={setCancelling}
        />
      )}
      {bookings.hasNextPage && (
        <button
          className="secondary more"
          disabled={bookings.isFetching}
          onClick={() => bookings.fetchNextPage()}
        >
          Show more
        </button>
      )}
      {cancelling && <CancelBooking booking={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}

interface TableProps {
  bookings: AdminBooking[];
  empty: string;
  onCancel?: (booking: AdminBooking) => void;
}

export function BookingsTable({ bookings, empty, onCancel }: TableProps) {
  if (bookings.length === 0) return <p className="panel muted">{empty}</p>;
  return (
    <div className="panel scroll">
      <table>
        <thead>
          <tr>
            <th>Reference</th>
            <th>Buyer</th>
            <th>Order</th>
            <th>Booked</th>
            <th>Status</th>
            <th className="num">Total</th>
            {onCancel && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {bookings.map((b) => (
            <tr key={b.id}>
              <td title={b.id}>{b.id.slice(0, 8)}</td>
              <td>{b.userId}</td>
              <td>
                {b.concertName}
                <br />
                <span className="muted">
                  {b.items.map((i) => `${i.quantity} × ${TIER_NAMES[i.tier]}`).join(', ')}
                </span>
              </td>
              <td className="nowrap">{formatShortDate(b.createdAt)}</td>
              <td>
                <span className={`status ${b.status}`}>{STATUS[b.status]}</span>
                {b.refundDue && <small className="muted">Refund in progress</small>}
              </td>
              <td className="num">{formatUsd(b.totalCents)}</td>
              {onCancel && (
                <td className="num">
                  {b.status === 'CONFIRMED' && (
                    <button
                      className="secondary"
                      aria-label={`Cancel booking ${b.id.slice(0, 8)}`}
                      onClick={() => onCancel(b)}
                    >
                      Cancel
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CancelBooking({ booking, onClose }: { booking: AdminBooking; onClose: () => void }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelBooking(booking.id),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title="Cancel this booking?"
      action={`Cancel and refund ${formatUsd(booking.totalCents)}`}
      pending={cancel.isPending}
      error={cancel.error}
      onConfirm={() => cancel.mutate()}
      onClose={onClose}
    >
      <p>
        {booking.userId} will be refunded and the tickets for {booking.concertName} go back on sale.
        This cannot be undone.
      </p>
    </ConfirmDialog>
  );
}
