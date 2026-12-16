import { describe, expect, test } from 'vitest';
import { dayTooltipText } from './dayTooltip';

describe('dayTooltipText', () => {
  test('shows the weekday, date and count, including 0', () => {
    expect(dayTooltipText('2024-12-10', 0)).toBe('Tue, 10 Dec · 0 questions');
    expect(dayTooltipText('2024-12-10', 8)).toBe('Tue, 10 Dec · 8 questions');
  });

  test('uses the singular for one question', () => {
    expect(dayTooltipText('2025-01-01', 1)).toBe('Wed, 1 Jan · 1 question');
  });
});
