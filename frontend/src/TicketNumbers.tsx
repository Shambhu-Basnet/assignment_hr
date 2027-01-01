import type { Tier } from './api';
import { ticketLabel } from './format';

export function TicketNumbers({ tickets }: { tickets: { tier: Tier; number: number }[] }) {
  return (
    <ul className="numbers">
      {tickets.map((t) => (
        <li key={`${t.tier}-${t.number}`}>{ticketLabel(t.tier, t.number)}</li>
      ))}
    </ul>
  );
}
