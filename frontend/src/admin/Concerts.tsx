import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatCount, formatShortDate, formatUsd, TIER_NAMES } from '../format';
import { deleteConcert, getAdminConcerts, type AdminConcert } from './api';
import { ConcertForm } from './ConcertForm';
import { ConfirmDialog } from '../Dialog';
import { LoadState } from './LoadState';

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
          Add concert
        </button>
      </div>
      <LoadState query={concerts} />
      {concerts.data?.length === 0 && (
        <p className="panel muted">No concerts yet. Add one to start selling.</p>
      )}
      <div className="concerts">
        {concerts.data?.map((c) => (
          <article key={c.id} className="panel">
            <header>
              <div>
                <h2>{c.name}</h2>
                <p className="muted">
                  {c.venue}, {formatShortDate(c.startsAt)}
                </p>
              </div>
              <div className="actions">
                <button
                  className="secondary"
                  aria-label={`Edit ${c.name}`}
                  onClick={() => setEditing(c)}
                >
                  Edit
                </button>
                {c.bookingCount === 0 && (
                  <button
                    className="secondary"
                    aria-label={`Delete ${c.name}`}
                    onClick={() => setDeleting(c)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </header>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th className="num">Price</th>
                    <th className="num">Capacity</th>
                    <th className="num">Sold</th>
                    <th className="num">On hold</th>
                    <th className="num">Available</th>
                  </tr>
                </thead>
                <tbody>
                  {c.tiers.map((t) => (
                    <tr key={t.tier}>
                      <td>{TIER_NAMES[t.tier]}</td>
                      <td className="num">{formatUsd(t.priceCents)}</td>
                      <td className="num">{formatCount(t.capacity)}</td>
                      <td className="num">{formatCount(t.sold)}</td>
                      <td className="num">{formatCount(t.capacity - t.sold - t.available)}</td>
                      <td className="num">{formatCount(t.available)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
