// Mirrors client/src/lib/feeBadge.ts — the same fee-status badge text a
// teacher sees on the web, used by the Fees and Reports screens so both
// platforms and both screens read the same.
import type { FeeStatus, StudentFeeStatus } from '../types';
import { formatMonthLabel } from './classroomDate';

export const FEE_STATUS_LABEL: Record<FeeStatus, string> = { paid: 'Paid', partial: 'Partial', pending: 'Pending' };

// A plain "typed amount above the fee" check — used only for the pre-save "Save anyway?" warning
// (FeeStatusScreen.tsx), which has to work on a freshly-typed draft that hasn't been saved yet, so it can't know
// about carry-forward.
export function isOverpaid(s: StudentFeeStatus): boolean {
  return s.expectedAmount != null && s.amount > s.expectedAmount;
}

// The real "Overpaid" badge trigger (issue #44): true only once an excess couldn't be carried forward within the
// 12-month cap (classroomFees.js's computeFeePeriod) — a plain large payment that successfully carries forward
// shows "Paid", not this.
export function hasOverflow(s: StudentFeeStatus): boolean {
  return s.overflowAmount > 0;
}

export function feeBadgeText(s: StudentFeeStatus): string {
  if (s.expectedAmount == null) return s.amount > 0 ? `Paid ₹${s.amount}` : 'Pending';
  if (hasOverflow(s)) return `Overpaid · Paid ₹${s.amount} (+₹${s.overflowAmount})`;
  const owed = s.expectedAmount - s.appliedAmount;
  switch (s.status) {
    case 'paid':
      // Nothing newly entered this period and it's still fully paid: it's riding on an earlier month's credit.
      return s.carriedInAmount > 0 && s.amount === 0 && s.carriedInFrom
        ? `Paid ₹${s.appliedAmount} (advance from ${formatMonthLabel(s.carriedInFrom)})`
        : `Paid ₹${s.appliedAmount}`;
    case 'partial':
      return `Partial · Paid ₹${s.appliedAmount} · Owes ₹${owed}`;
    default:
      return `Pending · Owes ₹${owed}`;
  }
}
