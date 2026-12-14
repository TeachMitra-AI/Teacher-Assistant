// Fee badge text shared by the Fees and Reports tabs, so one student and month always reads the same on both.
// mobile/src/lib/feeBadge.ts mirrors it.
import type { StudentFeeStatus } from '../types';
import { formatMonthLabel } from './classroomDate';

// A plain "typed amount above the fee" check — used only for the pre-save "Save anyway?" warning (FeeStatusBoard.tsx),
// which has to work on a freshly-typed draft that hasn't been saved yet, so it can't know about carry-forward.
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
  // \u2060 (word joiner) stops a narrow badge from breaking the line between "+" and "₹".
  if (hasOverflow(s)) return `Overpaid · Paid ₹${s.amount} (+\u2060₹${s.overflowAmount})`;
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
