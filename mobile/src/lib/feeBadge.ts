// Mirrors client/src/lib/feeBadge.ts — the same fee-status badge text a
// teacher sees on the web, used by the Fees and Reports screens so both
// platforms and both screens read the same.
import type { FeeStatus, StudentFeeStatus } from '../types';

export const FEE_STATUS_LABEL: Record<FeeStatus, string> = { paid: 'Paid', partial: 'Partial', pending: 'Pending' };

export function isOverpaid(s: StudentFeeStatus): boolean {
  return s.expectedAmount != null && s.amount > s.expectedAmount;
}

export function feeBadgeText(s: StudentFeeStatus): string {
  if (s.expectedAmount == null) return s.amount > 0 ? `Paid ₹${s.amount}` : 'Pending';
  if (isOverpaid(s)) return `Overpaid · Paid ₹${s.amount} (+₹${s.amount - s.expectedAmount})`;
  const owed = s.expectedAmount - s.amount;
  switch (s.status) {
    case 'paid':
      return `Paid ₹${s.amount}`;
    case 'partial':
      return `Partial · Paid ₹${s.amount} · Owes ₹${owed}`;
    default:
      return `Pending · Owes ₹${owed}`;
  }
}
