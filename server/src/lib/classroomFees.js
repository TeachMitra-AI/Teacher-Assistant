// Classroom Management fee/payment status (docs/classroom-feature-plan.md, docs/fee-tracking-amounts-plan.md).
// Status is derived from amount vs expectedAmount, never stored: a student with no FeeRecord for a period reads
// as "pending". Shared by GET .../fees and GET .../fees/export so their numbers match.
const { compareByRollNumber } = require('./classroomStudents');

/**
 * paid: amount >= expectedAmount. partial: something paid, not enough. pending: nothing paid.
 * A null `expectedAmount` (no class feeAmount when the record was touched) falls back to paid (amount > 0) / pending.
 * @param {number} amount
 * @param {number | null} expectedAmount
 */
function deriveFeeStatus(amount, expectedAmount) {
  const paidSoFar = amount || 0;
  if (expectedAmount == null) return paidSoFar > 0 ? 'paid' : 'pending';
  if (paidSoFar <= 0) return 'pending';
  if (paidSoFar >= expectedAmount) return 'paid';
  return 'partial';
}

// A single period's excess carries forward at most this many months' worth of the relevant fee before the
// remainder is left flagged as "overpaid" on the period where it was entered — a typed-in-error amount (e.g.
// ₹999,999 instead of ₹9,999) stays visible instead of silently funding a year-plus of invisible advance credit
// (issue #44).
const MAX_CARRY_FORWARD_MONTHS = 12;

const PERIOD_RE = /^(\d{4})-(\d{2})$/;

// Stricter than classroomAttendance.js's isValidMonth: also checks the month is 01-12, which the walk below
// (nextPeriod) assumes. A period that only matches the "YYYY-MM" shape (e.g. "2026-13") never resolves
// chronologically — nextPeriod would increment its month forever without ever reaching a real calendar boundary.
function isValidFeePeriod(value) {
  if (typeof value !== 'string') return false;
  const m = PERIOD_RE.exec(value);
  if (!m) return false;
  const month = Number(m[2]);
  return month >= 1 && month <= 12;
}

function nextPeriod(period) {
  const [, yearStr, monthStr] = PERIOD_RE.exec(period);
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-12
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * Walks a student's FeeRecord history month by month up to (and including) `uptoPeriod`, carrying any amount paid
 * beyond a period's expectedAmount into the next period(s) until it's used up (issue #44). Nothing here is stored:
 * it's recomputed from the raw per-period `amount`/`expectedAmount` on every call, so editing or removing a payment
 * changes every later period's numbers on the next read, with no separate invalidation step.
 *
 * The 12-month cap (MAX_CARRY_FORWARD_MONTHS) is only checked at the moment new money is entered (`amount > 0` for
 * that period) — a period that's purely passing through already-carried credit, with nothing newly entered, never
 * re-triggers it, so a later fee change can't retroactively flag an advance that was already fine when it was made.
 *
 * @param {Array<{period: string, amount: number|null, expectedAmount: number|null}>} records a student's FeeRecord rows, any order, any period
 * @param {number | null} classFeeAmount the class's CURRENT feeAmount, used as the expected amount for any period with no row of its own
 * @param {string} uptoPeriod "YYYY-MM" period to compute; rows after it are ignored (the future can't affect it)
 * @returns {{
 *   period: string, amount: number, expectedAmount: number|null, appliedAmount: number,
 *   carriedInAmount: number, carriedInFrom: string|null, overflowAmount: number,
 *   status: 'paid'|'partial'|'pending',
 * }}
 */
function computeFeePeriod(records, classFeeAmount, uptoPeriod) {
  // A record with an out-of-range month (e.g. "2026-13") is excluded rather than walked — same as if it didn't
  // exist, which was its effective behaviour before carry-forward existed (routes/classroom.js also rejects such a
  // period for `uptoPeriod` itself before it ever reaches here; this is defense-in-depth for the stored side).
  const byPeriod = new Map(
    records.filter((r) => isValidFeePeriod(r.period) && r.period <= uptoPeriod).map((r) => [r.period, r])
  );
  const periods = [...byPeriod.keys()];
  let period = periods.length > 0 ? periods.reduce((min, p) => (p < min ? p : min)) : uptoPeriod;

  let carryIn = 0;
  let carryInOrigin = null;
  let result;
  for (;;) {
    const record = byPeriod.get(period);
    const entered = record?.amount || 0;
    const expectedAmount = record ? record.expectedAmount : classFeeAmount;

    let appliedAmount = entered;
    let carryOut = carryIn;
    let carryOutOrigin = carryInOrigin;
    let overflowAmount = 0;
    if (expectedAmount != null) {
      const pool = carryIn + entered;
      appliedAmount = Math.min(pool, expectedAmount);
      const rawExcess = pool - expectedAmount;
      if (entered > 0) {
        // New money was typed this period: sanity-check the resulting excess against this period's own fee, and
        // attribute any carry-out to this period (the most recent point a teacher actually acted).
        const cap = MAX_CARRY_FORWARD_MONTHS * expectedAmount;
        carryOut = Math.max(0, Math.min(rawExcess, cap));
        overflowAmount = Math.max(0, rawExcess - cap);
        carryOutOrigin = carryOut > 0 ? period : null;
      } else {
        // Nothing new this period — just passing an existing credit through, already capped at its origin.
        carryOut = Math.max(0, rawExcess);
        carryOutOrigin = carryOut > 0 ? carryInOrigin : null;
      }
    }

    result = {
      period,
      amount: entered,
      expectedAmount,
      appliedAmount,
      carriedInAmount: carryIn,
      carriedInFrom: carryIn > 0 ? carryInOrigin : null,
      overflowAmount,
      status: deriveFeeStatus(appliedAmount, expectedAmount),
    };

    if (period === uptoPeriod) break;
    carryIn = carryOut;
    carryInOrigin = carryOutOrigin;
    period = nextPeriod(period);
  }
  return result;
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {{classId: string, teacherId: string, period: string}} params
 */
async function getClassFeeStatus(prisma, { classId, teacherId, period }) {
  const [cls, students, records] = await Promise.all([
    prisma.schoolClass.findUnique({ where: { id: classId }, select: { feeAmount: true } }),
    prisma.student.findMany({ where: { classId, teacherId, active: true }, orderBy: { name: 'asc' } }),
    // Every period, not just the one requested: carrying an excess forward needs the student's whole history.
    prisma.feeRecord.findMany({ where: { classId, teacherId } }),
  ]);
  students.sort(compareByRollNumber);

  const classFeeAmount = cls?.feeAmount ?? null;
  const recordsByStudent = new Map();
  for (const r of records) {
    if (!recordsByStudent.has(r.studentId)) recordsByStudent.set(r.studentId, []);
    recordsByStudent.get(r.studentId).push(r);
  }
  const perStudent = students.map((s) => {
    const computed = computeFeePeriod(recordsByStudent.get(s.id) || [], classFeeAmount, period);
    return {
      studentId: s.id,
      name: s.name,
      rollNumber: s.rollNumber,
      status: computed.status,
      amount: computed.amount,
      expectedAmount: computed.expectedAmount,
      appliedAmount: computed.appliedAmount,
      carriedInAmount: computed.carriedInAmount,
      carriedInFrom: computed.carriedInFrom,
      overflowAmount: computed.overflowAmount,
    };
  });

  const paid = perStudent.filter((s) => s.status === 'paid').length;
  const partial = perStudent.filter((s) => s.status === 'partial').length;
  const pending = perStudent.length - paid - partial;
  // appliedAmount, not the raw amount entered, so one big payment can't inflate "collected" past "expected" (issue #44).
  const totalCollected = perStudent.reduce((sum, s) => sum + s.appliedAmount, 0);
  const totalExpected = perStudent.reduce((sum, s) => sum + (s.expectedAmount || 0), 0);
  // Summed per student, not (totalExpected - totalCollected), so one student's overpayment can't hide another's unpaid balance.
  const totalPending = perStudent.reduce((sum, s) => sum + Math.max((s.expectedAmount || 0) - s.appliedAmount, 0), 0);

  return {
    period,
    totalStudents: perStudent.length,
    paid,
    partial,
    pending,
    feeAmount: classFeeAmount,
    totalCollected,
    totalExpected,
    totalPending,
    perStudent,
  };
}

/** Teacher-wide (all classes) fee counts/totals for one period (Analytics). */
async function getTeacherFeeCounts(prisma, { teacherId, period }) {
  const [students, records, classes] = await Promise.all([
    prisma.student.findMany({ where: { teacherId, active: true }, select: { id: true, classId: true } }),
    // Every period, not just the one requested — see getClassFeeStatus.
    prisma.feeRecord.findMany({ where: { teacherId } }),
    prisma.schoolClass.findMany({ where: { teacherId }, select: { id: true, feeAmount: true } }),
  ]);

  const classFeeById = new Map(classes.map((c) => [c.id, c.feeAmount]));
  const recordsByStudent = new Map();
  for (const r of records) {
    if (!recordsByStudent.has(r.studentId)) recordsByStudent.set(r.studentId, []);
    recordsByStudent.get(r.studentId).push(r);
  }

  let paid = 0;
  let partial = 0;
  let totalCollected = 0;
  let totalExpected = 0;
  for (const s of students) {
    const classFeeAmount = classFeeById.get(s.classId) ?? null;
    const computed = computeFeePeriod(recordsByStudent.get(s.id) || [], classFeeAmount, period);
    if (computed.status === 'paid') paid += 1;
    else if (computed.status === 'partial') partial += 1;
    totalCollected += computed.appliedAmount;
    totalExpected += computed.expectedAmount || 0;
  }

  const totalStudents = students.length;
  const pending = totalStudents - paid - partial;
  return { period, totalStudents, paid, partial, pending, totalCollected, totalExpected };
}

module.exports = {
  deriveFeeStatus,
  computeFeePeriod,
  getClassFeeStatus,
  getTeacherFeeCounts,
  isValidFeePeriod,
  MAX_CARRY_FORWARD_MONTHS,
};
