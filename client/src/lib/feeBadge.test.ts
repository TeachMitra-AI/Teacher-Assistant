import { describe, expect, test } from 'vitest';
import { feeBadgeText, isOverpaid, hasOverflow } from './feeBadge';
import type { StudentFeeStatus } from '../types';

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
  test('paid in full this period', () => {
    expect(feeBadgeText(student({ status: 'paid', amount: 500, appliedAmount: 500 }))).toBe('Paid ₹500');
  });

  test('partial', () => {
    expect(feeBadgeText(student({ status: 'partial', amount: 200, appliedAmount: 200 }))).toBe('Partial · Paid ₹200 · Owes ₹300');
  });

  test('pending', () => {
    expect(feeBadgeText(student({ status: 'pending' }))).toBe('Pending · Owes ₹500');
  });

  test('no class fee set falls back to a plain paid/pending read', () => {
    expect(feeBadgeText(student({ expectedAmount: null }))).toBe('Pending');
    expect(feeBadgeText(student({ status: 'paid', amount: 900, expectedAmount: null }))).toBe('Paid ₹900');
  });

  test('a large payment that fully carries forward shows Paid, not Overpaid (issue #44)', () => {
    expect(feeBadgeText(student({ status: 'paid', amount: 900, appliedAmount: 500 }))).toBe('Paid ₹500');
  });

  test('paid entirely from carried-forward credit shows the advance marker', () => {
    expect(
      feeBadgeText(
        student({ status: 'paid', amount: 0, appliedAmount: 500, carriedInAmount: 500, carriedInFrom: '2026-12' })
      )
    ).toBe('Paid ₹500 (advance from December 2026)');
  });

  test('a fresh payment this period does not use the advance wording, even with leftover credit', () => {
    expect(
      feeBadgeText(
        student({ status: 'paid', amount: 100, appliedAmount: 500, carriedInAmount: 400, carriedInFrom: '2026-12' })
      )
    ).toBe('Paid ₹500');
  });

  test('partial from carried-forward credit does not use the advance wording', () => {
    expect(
      feeBadgeText(
        student({ status: 'partial', amount: 0, appliedAmount: 5000, expectedAmount: 10000, carriedInAmount: 5000, carriedInFrom: '2026-12' })
      )
    ).toBe('Partial · Paid ₹5000 · Owes ₹5000');
  });

  test('an excess beyond the 12-month cap stays flagged Overpaid on the origin month, showing only the un-absorbed remainder', () => {
    expect(
      feeBadgeText(student({ status: 'paid', amount: 999999, appliedAmount: 10000, expectedAmount: 10000, overflowAmount: 869999 }))
    ).toBe('Overpaid · Paid ₹999999 (+⁠₹869999)');
  });

  test('a null carriedInFrom with a positive carriedInAmount falls back to the plain text instead of throwing', () => {
    // Shouldn't happen given today's server invariant, but must degrade safely rather than crash if it ever does.
    expect(
      feeBadgeText(student({ status: 'paid', amount: 0, appliedAmount: 500, carriedInAmount: 500, carriedInFrom: null }))
    ).toBe('Paid ₹500');
  });
});

describe('isOverpaid', () => {
  test('a plain, immediate check of the typed/raw amount against the fee — the pre-save warning, not the badge', () => {
    expect(isOverpaid(student({ amount: 600 }))).toBe(true);
    expect(isOverpaid(student({ amount: 500 }))).toBe(false);
    expect(isOverpaid(student({ amount: 600, expectedAmount: null }))).toBe(false);
  });
});

describe('hasOverflow', () => {
  test('true only when the server reports an un-absorbed overflow', () => {
    expect(hasOverflow(student({ overflowAmount: 0 }))).toBe(false);
    expect(hasOverflow(student({ overflowAmount: 1 }))).toBe(true);
    // A plain large amount with no overflow is NOT flagged — this is the behaviour issue #44 changed.
    expect(hasOverflow(student({ amount: 900, expectedAmount: 500, overflowAmount: 0 }))).toBe(false);
  });
});
