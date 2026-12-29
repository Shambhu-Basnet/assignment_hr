export type Tier = 'VIP' | 'FRONT_ROW' | 'GA';

export interface Concert {
  id: string;
  /** Picks the artwork, 0 to 19. */
  poster: number;
  name: string;
  venue: string;
  startsAt: string;
  /** Cheapest tier still on sale; null when sold out. */
  fromCents: number | null;
}

export interface TierAvailability {
  tier: Tier;
  priceCents: number;
  available: number;
  capacity: number;
}

export interface TicketPage {
  numbers: number[];
  nextAfter: number | null;
}

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';

export interface Booking {
  id: string;
  status: BookingStatus;
  totalCents: number;
  tickets: { tier: Tier; number: number }[];
}

export interface MyBooking extends Booking {
  createdAt: string;
  concertId: string;
  poster: number;
  concertName: string;
  venue: string;
  startsAt: string;
  items: { tier: Tier; quantity: number }[];
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'BUYER' | 'ADMIN';
}

export interface Order {
  concertId: string;
  items: { tier: Tier; quantity: number }[];
  /** What the buyer sees. The server refuses the order if the price has changed. */
  expectedTotalCents: number;
  simulatePayment: 'success' | 'failure';
}

/** The server answered, and the answer is a definite "no". */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** No usable answer: the booking may or may not have gone through. */
export class UncertainError extends Error {}

/** For requests that are safe to repeat. Booking has its own handling below. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }).catch(() => {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new ApiError(data?.error?.message ?? 'The server is not responding.', data?.error?.code);
  }
  return data as T;
}

const getJson = <T>(path: string) => request<T>('GET', path);

export const getMe = () => getJson<{ user: User | null }>('/auth/me').then((r) => r.user);

export const login = (input: { email: string; password: string }) =>
  request<{ user: User }>('POST', '/auth/login', input).then((r) => r.user);

export const register = (input: { name: string; email: string; password: string }) =>
  request<{ user: User }>('POST', '/auth/register', input).then((r) => r.user);

export const logout = () => request<void>('POST', '/auth/logout');

export const getMyBookings = () =>
  getJson<{ bookings: MyBooking[] }>('/bookings').then((r) => r.bookings);

export const getConcerts = () => getJson<Concert[]>('/concerts');

export const getAvailability = (concertId: string) =>
  getJson<{ tiers: TierAvailability[] }>(`/concerts/${concertId}/availability`);

export const getTickets = (concertId: string, tier: Tier, after: number) =>
  getJson<TicketPage>(`/concerts/${concertId}/tickets?tier=${tier}&after=${after}`);

export const getBooking = (id: string) =>
  getJson<{ booking: Booking }>(`/bookings/${id}`).then((r) => r.booking);

/** Returns the booking whatever its status; FAILED and EXPIRED are results, not errors. */
export async function createBooking(order: Order, key: string): Promise<Booking> {
  let res: Response;
  try {
    res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(order),
    });
  } catch {
    throw new UncertainError();
  }
  const body = await res.json().catch(() => null);
  if (body?.booking) return body.booking;
  // HIGH_DEMAND is a 503 that guarantees nothing was booked.
  if (body?.error && (res.status < 500 || body.error.code === 'HIGH_DEMAND')) {
    throw new ApiError(body.error.message, body.error.code);
  }
  throw new UncertainError();
}
