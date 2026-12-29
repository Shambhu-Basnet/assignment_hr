import type { Tier } from './api';

export const TIER_NAMES: Record<Tier, string> = {
  VIP: 'VIP',
  FRONT_ROW: 'Front Row',
  GA: 'General Admission',
};

const PREFIX: Record<Tier, string> = { VIP: 'VIP', FRONT_ROW: 'FR', GA: 'GA' };

export const ticketLabel = (tier: Tier, number: number) =>
  `${PREFIX[tier]}-${String(number).padStart(3, '0')}`;

// Number and date layout follow the user's locale; the currency is always USD.
const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
export const formatUsd = (cents: number) => usd.format(cents / 100);

const date = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});
export const formatDate = (iso: string) => date.format(new Date(iso));

const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatShortDate = (iso: string) => shortDate.format(new Date(iso));

const count = new Intl.NumberFormat();
export const formatCount = (n: number) => count.format(n);

const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric' });
export const dateParts = (iso: string) => {
  const d = new Date(iso);
  return { month: month.format(d), day: day.format(d) };
};

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** "tomorrow" or "in 12 days", by calendar day; null once the concert has started. */
export function formatCountdown(iso: string): string | null {
  const start = new Date(iso);
  const now = new Date();
  if (start <= now) return null;
  const days = Math.round((start.setHours(0, 0, 0, 0) - now.setHours(0, 0, 0, 0)) / 86_400_000);
  return relative.format(days, 'day');
}
