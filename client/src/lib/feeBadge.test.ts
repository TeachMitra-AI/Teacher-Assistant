import { describe, expect, test } from 'vitest';
import { feeBadgeText, isOverpaid } from './feeBadge';
import type { StudentFeeStatus } from '../types';

function student(overrides: Partial<StudentFeeStatus> = {}): StudentFeeStatus {
  return { studentId: 's1', name: 'Asha', rollNumber: '1', status: 'pending', amount: 0, expectedAmount: 500, ...overrides };
}

describe('feeBadgeText', () => {
  test.each([
    ['paid', 500, 500, 'Paid ₹500'],
    ['partial', 200, 500, 'Partial · Paid ₹200 · Owes ₹300'],
    ['paid', 900, 500, 'Overpaid · Paid ₹900 (+\u2060₹400)'],
    ['pending', 0, 500, 'Pending · Owes ₹500'],
    ['pending', 0, null, 'Pending'],
    ['paid', 900, null, 'Paid ₹900'],
    ['pending', 0, 0, 'Pending · Owes ₹0'],
    ['paid', 100, 0, 'Overpaid · Paid ₹100 (+\u2060₹100)'],
  ] as const)('%s, ₹%s paid of %s reads "%s"', (status, amount, expectedAmount, text) => {
    expect(feeBadgeText(student({ status, amount, expectedAmount }))).toBe(text);
  });
});

describe('isOverpaid', () => {
  test('only when the amount is above a set fee', () => {
    expect(isOverpaid(student({ amount: 600 }))).toBe(true);
    expect(isOverpaid(student({ amount: 500 }))).toBe(false);
    expect(isOverpaid(student({ amount: 600, expectedAmount: null }))).toBe(false);
  });
});
