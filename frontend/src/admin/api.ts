import { useSyncExternalStore } from 'react';
import { ApiError, type BookingStatus, type Tier } from '../api';

export interface TierSales {
  tier: Tier;
  priceCents: number;
  capacity: number;
  sold: number;
  available: number;
}

export interface AdminConcert {
  id: number;
  name: string;
  venue: string;
  startsAt: string;
  revenueCents: number;
  bookingCount: number;
  tiers: TierSales[];
}

export interface ConcertInput {
  name: string;
  venue: string;
  startsAt: string;
  tiers: { tier: Tier; priceCents: number; capacity: number }[];
}

export interface Overview {
  revenueCents: number;
  confirmedBookings: number;
  cancelledBookings: number;
  refundsDue: number;
  ticketsSold: number;
  ticketsTotal: number;
}

export interface AdminBooking {
  id: string;
  userId: string;
  concertName: string;
  status: BookingStatus;
  totalCents: number;
  refundDue: boolean;
  createdAt: string;
  items: { tier: Tier; quantity: number }[];
}

// --- Session: kept for this browser tab only ----------------------------------

const TOKEN_KEY = 'admin-token';
const listeners = new Set<() => void>();

export function setToken(token: string | null) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
  listeners.forEach((notify) => notify());
}

const getToken = () => sessionStorage.getItem(TOKEN_KEY);

export const useToken = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }, getToken);

// --- Requests -----------------------------------------------------------------

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }).catch(() => {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    if (data?.error?.code === 'UNAUTHORIZED') setToken(null); // expired: back to sign-in
    throw new ApiError(data?.error?.message ?? 'The server is not responding.');
  }
  return data as T;
}

export const login = (password: string) => send<{ token: string }>('POST', '/login', { password });
export const getOverview = () => send<Overview>('GET', '/overview');
export const getAdminConcerts = () => send<AdminConcert[]>('GET', '/concerts');
export const saveConcert = (id: number | null, input: ConcertInput) =>
  id === null
    ? send<{ id: number }>('POST', '/concerts', input)
    : send<{ id: number }>('PUT', `/concerts/${id}`, input);
export const deleteConcert = (id: number) => send<void>('DELETE', `/concerts/${id}`);
export const cancelBooking = (id: string) => send<unknown>('POST', `/bookings/${id}/cancel`);

export const getBookings = (filter: Record<string, string>) => {
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value));
  return send<{ bookings: AdminBooking[]; nextAfter: string | null }>('GET', `/bookings?${query}`);
};
