// Fee badge text shared by the Fees and Reports tabs, so one student and month always reads the same on both.
// mobile/src/lib/feeBadge.ts mirrors it.
import type { StudentFeeStatus } from '../types';

export function isOverpaid(s: StudentFeeStatus): boolean {
  return s.expectedAmount != null && s.amount > s.expectedAmount;
}

export function feeBadgeText(s: StudentFeeStatus): string {
  if (s.expectedAmount == null) return s.amount > 0 ? `Paid ₹${s.amount}` : 'Pending';
  // \u2060 (word joiner) stops a narrow badge from breaking the line between "+" and "₹".
  if (isOverpaid(s)) return `Overpaid · Paid ₹${s.amount} (+\u2060₹${s.amount - s.expectedAmount})`;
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
