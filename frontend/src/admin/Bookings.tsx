import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { formatShortDate, formatUsd, TIER_NAMES } from '../format';
import { cancelBooking, getAdminConcerts, getBookings, type AdminBooking } from './api';
import { ConfirmDialog } from '../Dialog';
import { EmptyState } from '../EmptyState';
import { Field } from '../Field';
import { LoadState } from '../LoadState';
import { STATUS_NAMES, StatusBadge } from '../StatusBadge';
import { toast } from '../toast';
import { DataTable, type Column } from './DataTable';

const COLUMNS: Column<AdminBooking>[] = [
  { label: 'Reference', cell: (b) => <span title={b.id}>{b.id.slice(0, 8)}</span> },
  { label: 'Buyer', cell: (b) => b.buyer },
  {
    label: 'Order',
    cell: (b) => (
      <>
        {b.concertName}
        <br />
        <span className="muted">
          {b.items.map((i) => `${i.quantity} × ${TIER_NAMES[i.tier]}`).join(', ')}
        </span>
      </>
    ),
  },
  { label: 'Booked', cell: (b) => formatShortDate(b.createdAt) },
  {
    label: 'Status',
    cell: (b) => (
      <>
        <StatusBadge status={b.status} />
        {b.refundDue && <small className="muted">Refund in progress</small>}
      </>
    ),
  },
  { label: 'Total', numeric: true, cell: (b) => formatUsd(b.totalCents) },
];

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

  const filtered = Boolean(concertId || status || text);
  function clearFilters() {
    setConcertId('');
    setStatus('');
    setText('');
    setSearch('');
  }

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
        <Field
          label="Search"
          type="search"
          placeholder="Reference or email"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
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
            {Object.entries(STATUS_NAMES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <button className="secondary" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      <LoadState query={bookings} rows={3} />
      {bookings.data && (
        <BookingsTable
          stale={bookings.isPlaceholderData}
          bookings={bookings.data.pages.flatMap((p) => p.bookings)}
          empty={filtered ? 'No bookings match these filters.' : 'No bookings yet.'}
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
  /** Still showing the previous filter's results. */
  stale?: boolean;
  onCancel?: (booking: AdminBooking) => void;
}

export function BookingsTable({ bookings, empty, stale, onCancel }: TableProps) {
  if (bookings.length === 0) return <EmptyState icon="ticket" title={empty} />;
  const columns = onCancel
    ? [
        ...COLUMNS,
        {
          label: 'Actions',
          hideLabel: true,
          numeric: true,
          cell: (b: AdminBooking) =>
            b.status === 'CONFIRMED' && (
              <button
                className="secondary small"
                aria-label={`Cancel booking ${b.id.slice(0, 8)}`}
                onClick={() => onCancel(b)}
              >
                Cancel
              </button>
            ),
        },
      ]
    : COLUMNS;
  return (
    <div className={`panel bookings ${stale ? 'is-stale' : ''}`} aria-busy={stale}>
      <DataTable label="Bookings" columns={columns} rows={bookings} rowKey={(b) => b.id} />
    </div>
  );
}

function CancelBooking({ booking, onClose }: { booking: AdminBooking; onClose: () => void }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelBooking(booking.id),
    onSuccess: () => {
      toast(`Booking cancelled. ${formatUsd(booking.totalCents)} goes back to ${booking.buyer}.`);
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
        {booking.buyer} will be refunded and the tickets for {booking.concertName} go back on sale.
        This cannot be undone.
      </p>
    </ConfirmDialog>
  );
}
