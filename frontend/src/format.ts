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
