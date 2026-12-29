import { request, type BookingStatus, type Tier } from '../api';
import { noticeSignedOut } from '../session';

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
  /** Email, or a demo name for bookings made before accounts existed. */
  buyer: string;
  concertName: string;
  status: BookingStatus;
  totalCents: number;
  refundDue: boolean;
  createdAt: string;
  items: { tier: Tier; quantity: number }[];
}

function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return request<T>(method, `/admin${path}`, body).catch((error) => {
    noticeSignedOut(error);
    throw error;
  });
}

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
