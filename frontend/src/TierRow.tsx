import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getTickets, type Tier, type TierAvailability } from './api';
import { formatCount, formatUsd, TIER_NAMES } from './format';
import { Icon } from './Icon';
import { Notice } from './Notice';
import { TicketNumbers } from './TicketNumbers';

interface Props {
  concertId: string;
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
      <div className="tier-info">
        <h3>{name}</h3>
        <p className="price">{formatUsd(tier.priceCents)}</p>
      </div>
      {soldOut ? (
        <span className="badge bad">Sold out</span>
      ) : (
        <div className="stepper" role="group" aria-label={`${name} quantity`}>
          <button
            aria-label={`Remove one ${name} ticket`}
            disabled={disabled || quantity === 0}
            onClick={() => onChange(quantity - 1)}
          >
            <Icon name="minus" />
          </button>
          <output>{quantity}</output>
          <button
            aria-label={`Add one ${name} ticket`}
            disabled={disabled || quantity >= max}
            onClick={() => onChange(quantity + 1)}
          >
            <Icon name="plus" />
          </button>
        </div>
      )}
      {/* If someone else buys the last tickets, a chosen quantity can still be removed. */}
      {soldOut && quantity > 0 && (
        <button className="link" disabled={disabled} onClick={() => onChange(0)}>
          Remove from order
        </button>
      )}
      {!soldOut && (
        <div className="tier-stock">
          <span className={low ? 'scarce' : 'muted'}>
            {low ? `Only ${tier.available} left` : `${formatCount(tier.available)} available`}
          </span>
          <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide ticket numbers' : 'See ticket numbers'}
          </button>
        </div>
      )}
      {open && !soldOut && <TicketList concertId={concertId} tier={tier.tier} />}
    </article>
  );
}

function TicketList({ concertId, tier }: { concertId: string; tier: Tier }) {
  const tickets = useInfiniteQuery({
    queryKey: ['tickets', concertId, tier],
    queryFn: ({ pageParam }) => getTickets(concertId, tier, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextAfter,
    refetchInterval: 5_000,
  });

  if (tickets.isPending) return <p className="muted">Loading…</p>;
  if (!tickets.data) {
    return (
      <Notice tone="bad" onRetry={tickets.refetch}>
        Could not load the ticket numbers.
      </Notice>
    );
  }
  return (
    <div className="tier-numbers">
      <TicketNumbers
        tickets={tickets.data.pages.flatMap((p) => p.numbers).map((number) => ({ tier, number }))}
      />
      {tickets.hasNextPage && (
        <button
          className="link"
          disabled={tickets.isFetchingNextPage}
          onClick={() => tickets.fetchNextPage()}
        >
          Show more
        </button>
      )}
    </div>
  );
}
