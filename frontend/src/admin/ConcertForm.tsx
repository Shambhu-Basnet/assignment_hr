import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Tier } from '../api';
import { TIER_NAMES } from '../format';
import { saveConcert, type AdminConcert, type ConcertInput } from './api';
import { Dialog } from '../Dialog';
import { Field } from '../Field';
import { Notice } from '../Notice';
import { toast } from '../toast';

const DEFAULTS: { tier: Tier; price: string; capacity: string }[] = [
  { tier: 'VIP', price: '100', capacity: '50' },
  { tier: 'FRONT_ROW', price: '50', capacity: '100' },
  { tier: 'GA', price: '10', capacity: '500' },
];

/** The value format of <input type="datetime-local">, in the admin's time zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ConcertForm({
  concert,
  onClose,
}: {
  concert: AdminConcert | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(concert?.name ?? '');
  const [venue, setVenue] = useState(concert?.venue ?? '');
  const [startsAt, setStartsAt] = useState(concert ? toLocalInput(concert.startsAt) : '');
  const [tiers, setTiers] = useState(
    concert?.tiers.map((t) => ({
      tier: t.tier,
      price: (t.priceCents / 100).toFixed(2),
      capacity: String(t.capacity),
    })) ?? DEFAULTS,
  );

  const save = useMutation({
    mutationFn: (input: ConcertInput) => saveConcert(concert?.id ?? null, input),
    onSuccess: () => {
      toast(concert ? 'Changes saved.' : `${name.trim()} is now on sale.`);
      void queryClient.invalidateQueries();
      onClose();
    },
  });

  const change = (tier: Tier, field: 'price' | 'capacity', value: string) =>
    setTiers((all) => all.map((t) => (t.tier === tier ? { ...t, [field]: value } : t)));

  return (
    <Dialog title={concert ? 'Edit concert' : 'Add concert'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            name,
            venue,
            startsAt: new Date(startsAt).toISOString(),
            tiers: tiers.map((t) => ({
              tier: t.tier,
              priceCents: Math.round(Number(t.price) * 100),
              capacity: Number(t.capacity),
            })),
          });
        }}
      >
        <Field
          label="Name"
          missing="Enter the concert’s name."
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="Venue"
          missing="Enter the venue."
          required
          maxLength={120}
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
        />
        <Field
          label="Starts at"
          hint={`In your time zone, ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}
          missing="Choose a date and time."
          type="datetime-local"
          required
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />

        <div className="tier-fields">
          <span aria-hidden="true">Tier</span>
          <span aria-hidden="true">Price (USD)</span>
          <span aria-hidden="true">Tickets</span>
          {tiers.map((t, i) => (
            <div key={t.tier} role="group" aria-label={TIER_NAMES[t.tier]}>
              <span>{TIER_NAMES[t.tier]}</span>
              <Field
                type="number"
                label={`${TIER_NAMES[t.tier]} price in USD`}
                hideLabel
                missing="Enter a price."
                required
                min="0.01"
                max="10000"
                step="0.01"
                value={t.price}
                onChange={(e) => change(t.tier, 'price', e.target.value)}
              />
              <Field
                type="number"
                label={`${TIER_NAMES[t.tier]} number of tickets`}
                hideLabel
                missing="Enter 0 or more."
                required
                // Tickets may already be sold, so the server only allows increases.
                min={concert?.tiers[i]?.capacity ?? 0}
                max="50000"
                value={t.capacity}
                onChange={(e) => change(t.tier, 'capacity', e.target.value)}
              />
            </div>
          ))}
        </div>
        <p className="field-hint">
          {concert
            ? 'You can add tickets but not remove them. Existing bookings keep the price they were made at.'
            : 'Enter 0 tickets for a tier you do not want to sell. You can add tickets later but not remove them.'}
        </p>

        {save.isError && (
          <Notice tone="bad" alert>
            {save.error.message}
          </Notice>
        )}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={save.isPending} aria-busy={save.isPending}>
            {save.isPending ? 'Saving…' : concert ? 'Save changes' : 'Add concert'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
