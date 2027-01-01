import type { BookingStatus } from './api';

export const STATUS_NAMES: Record<BookingStatus, string> = {
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  FAILED: 'Declined',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

const TONES: Record<BookingStatus, string> = {
  CONFIRMED: 'good',
  PENDING: 'warn',
  FAILED: 'bad',
  EXPIRED: 'bad',
  CANCELLED: '',
};

export const StatusBadge = ({ status }: { status: BookingStatus }) => (
  <span className={`badge ${TONES[status]}`}>{STATUS_NAMES[status]}</span>
);
