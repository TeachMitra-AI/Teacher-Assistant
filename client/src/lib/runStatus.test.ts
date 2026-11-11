import { describe, expect, test } from 'vitest';
import { waitingMessage } from './runStatus';

describe('waitingMessage', () => {
  test('opens with the key this app has always shown by default', () => {
    expect(waitingMessage(0)).toBe('waitingDefault');
    expect(waitingMessage(9_999)).toBe('waitingDefault');
  });

  test('acknowledges the wait at ten seconds', () => {
    expect(waitingMessage(10_000)).toBe('waitingStillWorking');
  });

  test('says so plainly once it is genuinely slow', () => {
    expect(waitingMessage(25_000)).toBe('waitingLonger');
    expect(waitingMessage(120_000)).toBe('waitingLonger');
  });

  test('changes at most twice, so the live region is not noisy', () => {
    const seen = new Set<string>();
    for (let ms = 0; ms <= 120_000; ms += 500) seen.add(waitingMessage(ms));
    expect(seen.size).toBe(3);
  });
});
