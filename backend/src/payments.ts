export type PaymentOutcome = 'success' | 'failure';

export interface ChargeRequest {
  /** The booking ID. Charging twice with the same key must charge only once. */
  idempotencyKey: string;
  amountCents: number;
  /** Demo only: lets the caller choose what the fake provider answers. */
  simulate: PaymentOutcome;
}

export interface PaymentProvider {
  charge(request: ChargeRequest): Promise<{ approved: boolean }>;
  /**
   * Refunds the charge if there was one, and blocks any later charge with the
   * same key. Safe to call repeatedly.
   */
  cancel(idempotencyKey: string): Promise<void>;
}

/** Stand-in for a real provider. State is in memory, so it is lost on restart. */
export class SimulatedPayments implements PaymentProvider {
  readonly state = new Map<string, 'charged' | 'declined' | 'cancelled'>();

  constructor(private readonly latencyMs = 100) {}

  async charge({ idempotencyKey, simulate }: ChargeRequest) {
    await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    if (!this.state.has(idempotencyKey)) {
      this.state.set(idempotencyKey, simulate === 'success' ? 'charged' : 'declined');
    }
    return { approved: this.state.get(idempotencyKey) === 'charged' };
  }

  async cancel(idempotencyKey: string) {
    this.state.set(idempotencyKey, 'cancelled');
  }
}
