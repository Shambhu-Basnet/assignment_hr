import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getTickets, type Tier, type TierAvailability } from './api';
import { formatUsd, ticketLabel, TIER_NAMES } from './format';

interface Props {
  concertId: number;
  tier: TierAvailability;
  quantity: number;
  max: number;
  disabled: boolean;
  onChange: (quantity: number) => void;
}

export function TierRow({ concertId, tier, quantity, max, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const name = TIER_NAMES[tier.tier];
  const soldOut = tier.available === 0;
  const low = !soldOut && tier.available <= Math.max(3, tier.capacity * 0.1);

  return (
    <article className={`tier ${soldOut ? 'is-soldout' : ''} ${quantity > 0 ? 'is-chosen' : ''}`}>
      <div className="tier-main">
        <div className="tier-info">
          <h2>{name}</h2>
          {/* The text below says the same, so the bar is hidden from screen readers. */}
          <div className={`stock ${low ? 'low' : ''}`} aria-hidden="true">
            <div style={{ width: `${(tier.available / tier.capacity) * 100}%` }} />
          </div>
          <p className={soldOut || low ? 'scarce' : 'muted'}>
            {soldOut
              ? 'Sold out'
              : low
                ? `Only ${tier.available} left`
                : `${tier.available} available`}
          </p>
        </div>
        <div className="tier-buy">
          <p className="price">{formatUsd(tier.priceCents)}</p>
          <div className="stepper" role="group" aria-label={`${name} quantity`}>
            <button
              aria-label={`Remove one ${name} ticket`}
              disabled={disabled || quantity === 0}
              onClick={() => onChange(quantity - 1)}
            >
              −
            </button>
            <output>{quantity}</output>
            <button
              aria-label={`Add one ${name} ticket`}
              disabled={disabled || quantity >= max}
              onClick={() => onChange(quantity + 1)}
            >
              +
            </button>
          </div>
        </div>
      </div>
      {!soldOut && (
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide tickets' : 'View available tickets'}
        </button>
      )}
      {open && !soldOut && <TicketList concertId={concertId} tier={tier.tier} />}
    </article>
  );
}

function TicketList({ concertId, tier }: { concertId: number; tier: Tier }) {
  const tickets = useInfiniteQuery({
    queryKey: ['tickets', concertId, tier],
    queryFn: ({ pageParam }) => getTickets(concertId, tier, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextAfter,
    refetchInterval: 5_000,
  });

  if (tickets.isPending) return <p className="muted">Loading…</p>;
  if (!tickets.data) return <p className="notice bad">Could not load the ticket list.</p>;
  return (
    <>
      <ul className="numbers">
        {tickets.data.pages
          .flatMap((p) => p.numbers)
          .map((n) => (
            <li key={n}>{ticketLabel(tier, n)}</li>
          ))}
      </ul>
      {tickets.hasNextPage && (
        <button className="link" onClick={() => tickets.fetchNextPage()}>
          Show more
        </button>
      )}
    </>
  );
}
