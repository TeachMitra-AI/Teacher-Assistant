// computeFeePeriod (issue #44: carry overpaid fees forward to the next months). Exercises the walk-forward logic
// directly against plain FeeRecord-shaped objects, rather than through HTTP — classroom.fees.test.js covers the
// route-level integration.
const { computeFeePeriod, isValidFeePeriod, MAX_CARRY_FORWARD_MONTHS } = require('../../src/lib/classroomFees');

function record(period, amount, expectedAmount) {
  return { period, amount, expectedAmount };
}

describe('computeFeePeriod', () => {
  test('no records at all reads as pending, falling back to the class feeAmount', () => {
    const result = computeFeePeriod([], 500, '2026-05');
    expect(result).toMatchObject({ amount: 0, expectedAmount: 500, appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 0, status: 'pending' });
  });

  test('a plain payment at or under the fee has no carry-in or overflow', () => {
    const records = [record('2026-05', 300, 500)];
    expect(computeFeePeriod(records, 500, '2026-05')).toMatchObject({ appliedAmount: 300, carriedInAmount: 0, overflowAmount: 0, status: 'partial' });
  });

  test('the worked example: 20,000 paid against a 10,000 fee carries forward one month, then runs out', () => {
    const records = [record('2026-12', 20000, 10000)];
    const dec = computeFeePeriod(records, 10000, '2026-12');
    expect(dec).toMatchObject({ amount: 20000, appliedAmount: 10000, overflowAmount: 0, status: 'paid' });

    const jan = computeFeePeriod(records, 10000, '2027-01');
    expect(jan).toMatchObject({ amount: 0, appliedAmount: 10000, carriedInAmount: 10000, carriedInFrom: '2026-12', status: 'paid' });

    const feb = computeFeePeriod(records, 10000, '2027-02');
    expect(feb).toMatchObject({ amount: 0, appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, status: 'pending' });
  });

  test('the worked example: 25,000 paid against a 10,000 fee leaves a partial third month', () => {
    const records = [record('2026-12', 25000, 10000)];
    expect(computeFeePeriod(records, 10000, '2026-12')).toMatchObject({ appliedAmount: 10000, overflowAmount: 0, status: 'paid' });
    expect(computeFeePeriod(records, 10000, '2027-01')).toMatchObject({ appliedAmount: 10000, carriedInAmount: 15000, carriedInFrom: '2026-12', status: 'paid' });
    expect(computeFeePeriod(records, 10000, '2027-02')).toMatchObject({ appliedAmount: 5000, carriedInAmount: 5000, carriedInFrom: '2026-12', status: 'partial' });
  });

  test('the worked example: 15,000 paid against a 10,000 fee leaves a partial second month', () => {
    const records = [record('2026-12', 15000, 10000)];
    expect(computeFeePeriod(records, 10000, '2026-12')).toMatchObject({ appliedAmount: 10000, overflowAmount: 0, status: 'paid' });
    expect(computeFeePeriod(records, 10000, '2027-01')).toMatchObject({ appliedAmount: 5000, carriedInAmount: 5000, carriedInFrom: '2026-12', status: 'partial' });
    expect(computeFeePeriod(records, 10000, '2027-02')).toMatchObject({ appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, status: 'pending' });
  });

  test('a new payment in a month that already holds carried-forward credit adds to it, and carries the remainder forward again', () => {
    const records = [record('2026-12', 15000, 10000), record('2027-01', 8000, 10000)];
    // Jan: carried-in 5,000 + entered 8,000 = 13,000 pool -> applied 10,000, 3,000 carries into Feb.
    expect(computeFeePeriod(records, 10000, '2027-01')).toMatchObject({ amount: 8000, appliedAmount: 10000, carriedInAmount: 5000, status: 'paid' });
    expect(computeFeePeriod(records, 10000, '2027-02')).toMatchObject({ appliedAmount: 3000, carriedInAmount: 3000, carriedInFrom: '2027-01', status: 'partial' });
  });

  test('editing an earlier payment changes a later period\'s carry-in on the next read, with nothing stored', () => {
    const paid = [record('2026-12', 20000, 10000)];
    expect(computeFeePeriod(paid, 10000, '2027-01')).toMatchObject({ appliedAmount: 10000, carriedInAmount: 10000, status: 'paid' });

    const edited = [record('2026-12', 10000, 10000)];
    expect(computeFeePeriod(edited, 10000, '2027-01')).toMatchObject({ appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, status: 'pending' });
  });

  test('a fee change applies to future, not-yet-touched months using each month\'s own current fee', () => {
    // Only Dec has its own row (old 500 snapshot); Jan/Feb are untouched and pick up the class's CURRENT feeAmount.
    const records = [record('2026-12', 500, 500)];
    const result = computeFeePeriod(records, 800, '2027-02');
    expect(result.expectedAmount).toBe(800);
    expect(result.status).toBe('pending');
  });

  test('a class with no feeAmount set does not participate in carry-forward (binary paid/pending fallback)', () => {
    const records = [record('2026-12', 999, null)];
    expect(computeFeePeriod(records, null, '2026-12')).toMatchObject({ appliedAmount: 999, carriedInAmount: 0, overflowAmount: 0, status: 'paid' });
    expect(computeFeePeriod(records, null, '2027-01')).toMatchObject({ amount: 0, appliedAmount: 0, carriedInAmount: 0, status: 'pending' });
  });

  test('an excess beyond the 12-month cap stays flagged as overpaid on the origin period, capped at exactly 12 months\' worth', () => {
    const feeAmount = 10000;
    // rawExcess = bigPayment - feeAmount = (MAX_CARRY_FORWARD_MONTHS + 3) * feeAmount, comfortably over the cap.
    const bigPayment = (MAX_CARRY_FORWARD_MONTHS + 4) * feeAmount;
    const records = [record('2026-01', bigPayment, feeAmount)];
    const origin = computeFeePeriod(records, feeAmount, '2026-01');
    expect(origin.appliedAmount).toBe(feeAmount);
    expect(origin.overflowAmount).toBe(3 * feeAmount);
    expect(origin.status).toBe('paid');

    // The origin itself absorbs one month; the capped 12 months' worth of carry-out absorbs the next 12, ending at 2027-01.
    expect(computeFeePeriod(records, feeAmount, '2027-01')).toMatchObject({ appliedAmount: feeAmount, carriedInAmount: feeAmount, status: 'paid' });
    expect(computeFeePeriod(records, feeAmount, '2027-02')).toMatchObject({ appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, status: 'pending' });
  });

  test('a fee decrease part-way through an existing advance chain does not retroactively flag it as overflow', () => {
    // Dec: 70,000 paid against a 10,000 fee -> 60,000 carries forward, comfortably within the 12-month cap (120,000).
    const records = [record('2026-12', 70000, 10000)];
    expect(computeFeePeriod(records, 10000, '2026-12').overflowAmount).toBe(0);
    // Four months later the class fee drops to 1,000 (12 * 1,000 = 12,000, less than what's still carrying), but
    // nothing new was entered in between, so the pass-through is never re-capped.
    const result = computeFeePeriod(records, 1000, '2027-04');
    expect(result.overflowAmount).toBe(0);
  });

  test('a stored record with an out-of-range month is excluded from the walk instead of crashing it', () => {
    // "2026-13" isn't a real calendar month; routes/classroom.js rejects it as `uptoPeriod` before this is ever
    // called, but a row like this could still exist as stored data. It must be ignored, not walked.
    const records = [record('2026-13', 999999, 10000), record('2027-01', 5000, 10000)];
    expect(computeFeePeriod(records, 10000, '2027-01')).toMatchObject({
      amount: 5000,
      appliedAmount: 5000,
      carriedInAmount: 0,
      overflowAmount: 0,
      status: 'partial',
    });
  });

  test('a stored record with month "00" is also excluded', () => {
    const records = [record('2026-00', 500, 10000)];
    expect(computeFeePeriod(records, 10000, '2027-01')).toMatchObject({ amount: 0, appliedAmount: 0, carriedInAmount: 0, status: 'pending' });
  });
});

describe('isValidFeePeriod', () => {
  test('accepts valid YYYY-MM periods with a real calendar month', () => {
    expect(isValidFeePeriod('2026-01')).toBe(true);
    expect(isValidFeePeriod('2026-12')).toBe(true);
  });

  test('rejects a month outside 01-12, even though it matches the plain YYYY-MM shape', () => {
    expect(isValidFeePeriod('2026-00')).toBe(false);
    expect(isValidFeePeriod('2026-13')).toBe(false);
    expect(isValidFeePeriod('2026-99')).toBe(false);
  });

  test('rejects malformed shapes and non-strings', () => {
    expect(isValidFeePeriod('2026-1')).toBe(false);
    expect(isValidFeePeriod('aug-2026')).toBe(false);
    expect(isValidFeePeriod(null)).toBe(false);
    expect(isValidFeePeriod(undefined)).toBe(false);
  });
});
