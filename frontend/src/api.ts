export type Tier = 'VIP' | 'FRONT_ROW' | 'GA';

export interface Concert {
  id: number;
  name: string;
  venue: string;
  startsAt: string;
}

export interface TierAvailability {
  tier: Tier;
  priceCents: number;
  available: number;
}

export interface TicketPage {
  numbers: number[];
  nextAfter: number | null;
}

export interface Booking {
  id: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED';
  totalCents: number;
  tickets: { tier: Tier; number: number }[];
}

export interface Order {
  concertId: number;
  items: { tier: Tier; quantity: number }[];
  simulatePayment: 'success' | 'failure';
}

/** The server answered, and the answer is a definite "no". */
export class ApiError extends Error {}

/** No usable answer: the booking may or may not have gone through. */
export class UncertainError extends Error {}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new ApiError(body?.error?.message ?? 'The server is not responding.');
  return body as T;
}

export const getConcerts = () => getJson<Concert[]>('/concerts');

export const getAvailability = (concertId: number) =>
  getJson<{ tiers: TierAvailability[] }>(`/concerts/${concertId}/availability`);

export const getTickets = (concertId: number, tier: Tier, after: number) =>
  getJson<TicketPage>(`/concerts/${concertId}/tickets?tier=${tier}&after=${after}`);

export const getBooking = (id: string) =>
  getJson<{ booking: Booking }>(`/bookings/${id}`).then((r) => r.booking);

/** Returns the booking whatever its status; FAILED and EXPIRED are results, not errors. */
export async function createBooking(order: Order, userId: string, key: string): Promise<Booking> {
  let res: Response;
  try {
    res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': userId, 'Idempotency-Key': key },
      body: JSON.stringify(order),
    });
  } catch {
    throw new UncertainError();
  }
  const body = await res.json().catch(() => null);
  if (body?.booking) return body.booking;
  // HIGH_DEMAND is a 503 that guarantees nothing was booked.
  if (body?.error && (res.status < 500 || body.error.code === 'HIGH_DEMAND')) {
    throw new ApiError(body.error.message);
  }
  throw new UncertainError();
}
