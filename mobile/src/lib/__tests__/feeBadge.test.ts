import { feeBadgeText, isOverpaid, hasOverflow, FEE_STATUS_LABEL } from '../feeBadge';
import type { StudentFeeStatus } from '../../types';

function student(overrides: Partial<StudentFeeStatus> = {}): StudentFeeStatus {
  return {
    studentId: 's1',
    name: 'Asha',
    rollNumber: '1',
    status: 'pending',
    amount: 0,
    expectedAmount: 500,
    appliedAmount: 0,
    carriedInAmount: 0,
    carriedInFrom: null,
    overflowAmount: 0,
    ...overrides,
  };
}

describe('feeBadgeText', () => {
  it('shows only paid or pending when the class has no fee amount', () => {
    expect(feeBadgeText(student({ expectedAmount: null }))).toBe('Pending');
    expect(feeBadgeText(student({ status: 'paid', amount: 900, expectedAmount: null }))).toBe('Paid ₹900');
  });

  it('shows what is owed when pending', () => {
    expect(feeBadgeText(student({ status: 'pending', amount: 0, expectedAmount: 500 }))).toBe('Pending · Owes ₹500');
  });

  it('shows paid amount and remaining owed when partial', () => {
    expect(feeBadgeText(student({ status: 'partial', amount: 200, appliedAmount: 200, expectedAmount: 500 }))).toBe('Partial · Paid ₹200 · Owes ₹300');
  });

  it('shows just the paid amount when paid exactly', () => {
    expect(feeBadgeText(student({ status: 'paid', amount: 500, appliedAmount: 500, expectedAmount: 500 }))).toBe('Paid ₹500');
  });

  it('a large payment that fully carries forward shows Paid, not Overpaid (issue #44)', () => {
    expect(feeBadgeText(student({ status: 'paid', amount: 600, appliedAmount: 500, expectedAmount: 500 }))).toBe('Paid ₹500');
  });

  it('paid entirely from carried-forward credit shows the advance marker', () => {
    expect(
      feeBadgeText(
        student({ status: 'paid', amount: 0, appliedAmount: 500, expectedAmount: 500, carriedInAmount: 500, carriedInFrom: '2026-12' })
      )
    ).toBe('Paid ₹500 (advance from December 2026)');
  });

  it('partial from carried-forward credit does not use the advance wording', () => {
    expect(
      feeBadgeText(
        student({ status: 'partial', amount: 0, appliedAmount: 5000, expectedAmount: 10000, carriedInAmount: 5000, carriedInFrom: '2026-12' })
      )
    ).toBe('Partial · Paid ₹5000 · Owes ₹5000');
  });

  it('shows the un-absorbed remainder when overpaid beyond the 12-month cap', () => {
    expect(
      feeBadgeText(student({ status: 'paid', amount: 999999, appliedAmount: 10000, expectedAmount: 10000, overflowAmount: 869999 }))
    ).toBe('Overpaid · Paid ₹999999 (+₹869999)');
  });

  it('a null carriedInFrom with a positive carriedInAmount falls back to the plain text instead of throwing', () => {
    // Shouldn't happen given today's server invariant, but must degrade safely rather than crash if it ever does.
    expect(
      feeBadgeText(student({ status: 'paid', amount: 0, appliedAmount: 500, carriedInAmount: 500, carriedInFrom: null }))
    ).toBe('Paid ₹500');
  });
});

describe('isOverpaid', () => {
  it('is a plain, immediate check of the typed/raw amount against the fee — the pre-save warning, not the badge', () => {
    expect(isOverpaid(student({ amount: 600, expectedAmount: 500 }))).toBe(true);
  });

  it('is false when amount does not exceed expectedAmount', () => {
    expect(isOverpaid(student({ amount: 500, expectedAmount: 500 }))).toBe(false);
  });

  it('is false when no fee amount is set', () => {
    expect(isOverpaid(student({ amount: 600, expectedAmount: null }))).toBe(false);
  });
});

describe('hasOverflow', () => {
  it('is true only when the server reports an un-absorbed overflow', () => {
    expect(hasOverflow(student({ overflowAmount: 0 }))).toBe(false);
    expect(hasOverflow(student({ overflowAmount: 1 }))).toBe(true);
  });

  it('is false for a plain large amount with no overflow — the behaviour issue #44 changed', () => {
    expect(hasOverflow(student({ amount: 900, expectedAmount: 500, overflowAmount: 0 }))).toBe(false);
  });
});

describe('FEE_STATUS_LABEL', () => {
  it('has a label for every fee status', () => {
    expect(FEE_STATUS_LABEL).toEqual({ paid: 'Paid', partial: 'Partial', pending: 'Pending' });
  });
});
