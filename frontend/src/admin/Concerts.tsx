import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatCount, formatShortDate, formatUsd, TIER_NAMES } from '../format';
import { deleteConcert, getAdminConcerts, type AdminConcert, type TierSales } from './api';
import { ConcertForm } from './ConcertForm';
import { ConfirmDialog } from '../Dialog';
import { EmptyState } from '../EmptyState';
import { Icon } from '../Icon';
import { LoadState } from '../LoadState';
import { toast } from '../toast';
import { DataTable, type Column } from './DataTable';

const COLUMNS: Column<TierSales>[] = [
  { label: 'Tier', cell: (t) => <strong>{TIER_NAMES[t.tier]}</strong> },
  { label: 'Price', numeric: true, cell: (t) => formatUsd(t.priceCents) },
  { label: 'Capacity', numeric: true, cell: (t) => formatCount(t.capacity) },
  { label: 'Sold', numeric: true, cell: (t) => formatCount(t.sold) },
  {
    label: 'On hold',
    numeric: true,
    cell: (t) => formatCount(t.capacity - t.sold - t.available),
  },
  { label: 'Available', numeric: true, cell: (t) => formatCount(t.available) },
];

const sum = (tiers: TierSales[], field: 'capacity' | 'sold' | 'available') =>
  tiers.reduce((total, t) => total + t[field], 0);

function SaleBadge({ concert }: { concert: AdminConcert }) {
  if (Date.parse(concert.startsAt) <= Date.now()) return <span className="badge">Ended</span>;
  return sum(concert.tiers, 'available') === 0 ? (
    <span className="badge bad">Sold out</span>
  ) : (
    <span className="badge good">On sale</span>
  );
}

export function Concerts() {
  const concerts = useQuery({
    queryKey: ['admin', 'concerts'],
    queryFn: getAdminConcerts,
    refetchInterval: 10_000,
  });
  const [editing, setEditing] = useState<AdminConcert | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AdminConcert | null>(null);

  return (
    <>
      <div className="heading">
        <h1>Concerts</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          <Icon name="plus" />
          Add concert
        </button>
      </div>
      <LoadState query={concerts} rows={2} />
      {concerts.data?.length === 0 && (
        <EmptyState icon="music" title="No concerts yet. Add one to start selling." />
      )}
      <div className="concerts">
        {concerts.data?.map((c) => (
          <article key={c.id} className="panel">
            <header>
              <div>
                <h2>
                  {c.name} <SaleBadge concert={c} />
                </h2>
                <p className="muted">
                  {c.venue}, {formatShortDate(c.startsAt)}
                </p>
                <p>
                  <strong>{formatUsd(c.revenueCents)}</strong> from{' '}
                  {formatCount(sum(c.tiers, 'sold'))} of {formatCount(sum(c.tiers, 'capacity'))}{' '}
                  tickets
                </p>
              </div>
              <div className="actions">
                <button
                  className="secondary small"
                  aria-label={`Edit ${c.name}`}
                  onClick={() => setEditing(c)}
                >
                  Edit
                </button>
                {c.bookingCount === 0 && (
                  <button
                    className="secondary small"
                    aria-label={`Delete ${c.name}`}
                    onClick={() => setDeleting(c)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </header>
            <DataTable
              label={`Ticket sales for ${c.name}`}
              columns={COLUMNS}
              rows={c.tiers}
              rowKey={(t) => t.tier}
            />
          </article>
        ))}
      </div>
      {editing && (
        <ConcertForm
          concert={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && <DeleteConcert concert={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function DeleteConcert({ concert, onClose }: { concert: AdminConcert; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteConcert(concert.id),
    onSuccess: () => {
      toast(`${concert.name} was deleted.`);
      void queryClient.invalidateQueries();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title="Delete this concert?"
      action="Delete concert"
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    >
      <p>{concert.name} and its unsold tickets will be removed. This cannot be undone.</p>
    </ConfirmDialog>
  );
}
