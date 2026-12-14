import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Check, Wallet } from 'lucide-react';
import { useToast } from '../Toast';
import ConfirmDialog from '../ConfirmDialog';
import { ApiError } from '../../api';
import { getFeeStatus, setFeeAmount } from '../../lib/classroomApi';
import { addMonths, currentMonthString, formatMonthLabel } from '../../lib/classroomDate';
import { feeBadgeText, isOverpaid } from '../../lib/feeBadge';
import type { ClassFeeStatus, StudentFeeStatus } from '../../types';

const CURRENT_MONTH = currentMonthString();

// One class's month-wise fee status (docs/fee-tracking-amounts-plan.md). Each student has an amount-paid input; status
// (paid/partial/pending) is derived server-side from that amount vs the class's fee amount, never set here. Unlike
// Attendance there's no bulk endpoint, so each save PATCHes immediately.
export default function FeeStatusBoard({ classId, className }: { classId: string; className: string }) {
  const { show } = useToast();

  const [period, setPeriod] = useState(CURRENT_MONTH);
  const [board, setBoard] = useState<ClassFeeStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  // Local text-entry state per student, kept apart from `board` so typing doesn't fight the loaded/optimistic amount until saved.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // An amount above the fee waiting for "Save anyway"; `amount` here is the typed one, not the saved one.
  const [overpayment, setOverpayment] = useState<StudentFeeStatus | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getFeeStatus(classId, period);
      setBoard(data);
      setDrafts(Object.fromEntries(data.perStudent.map((s) => [s.studentId, String(s.amount || '')])));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load fee status.');
    } finally {
      setLoading(false);
    }
  }, [classId, period]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(studentId: string, amount: number) {
    if (!board || savingId || amount < 0 || !Number.isInteger(amount)) return;
    setSavingId(studentId);
    try {
      const fee = await setFeeAmount(studentId, period, amount);
      setBoard((prev) => {
        if (!prev) return prev;
        const perStudent = prev.perStudent.map((s) =>
          s.studentId === studentId
            ? {
                ...s,
                amount: fee.amount,
                status: fee.status,
                expectedAmount: fee.expectedAmount,
                appliedAmount: fee.appliedAmount,
                carriedInAmount: fee.carriedInAmount,
                carriedInFrom: fee.carriedInFrom,
                overflowAmount: fee.overflowAmount,
              }
            : s
        );
        const paid = perStudent.filter((s) => s.status === 'paid').length;
        const partial = perStudent.filter((s) => s.status === 'partial').length;
        return {
          ...prev,
          perStudent,
          paid,
          partial,
          pending: perStudent.length - paid - partial,
          // appliedAmount, not the raw amount entered, so this merge can't push "collected" past "expected" (issue #44).
          totalCollected: perStudent.reduce((sum, s) => sum + s.appliedAmount, 0),
        };
      });
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not save payment.', 'error');
    } finally {
      setSavingId(null);
    }
  }

  function requestSave(student: StudentFeeStatus, amount: number) {
    if (savingId) return;
    const entered = { ...student, amount };
    if (isOverpaid(entered)) setOverpayment(entered);
    else save(student.studentId, amount);
  }

  return (
    <div className="classroom-attendance">
      <h2 className="classroom-panel-title">Fees — {className}</h2>
      <p className="classroom-hint">
        {board?.feeAmount != null
          ? `Monthly fee: ₹${board.feeAmount} per student. Set on the Classes tab.`
          : 'No monthly fee amount set for this class yet — set one on the Classes tab to track pending amounts.'}
      </p>

      <div className="classroom-date-nav">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setPeriod((m) => addMonths(m, -1))}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span className="classroom-date-display">{formatMonthLabel(period)}</span>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setPeriod((m) => addMonths(m, 1))}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>

      {loading && <p className="classroom-hint">Loading fee status…</p>}
      {!loading && error && <p className="auth-error">{error}</p>}

      {!loading && !error && board && (
        <>
          <div className="classroom-summary-tiles">
            <div className="classroom-summary-tile">
              <span className="classroom-summary-value">{board.totalStudents}</span>
              <span className="classroom-summary-label">Total Students</span>
            </div>
            <div className="classroom-summary-tile tile-present">
              <span className="classroom-summary-value">{board.paid}</span>
              <span className="classroom-summary-label">Paid</span>
            </div>
            <div className="classroom-summary-tile tile-partial">
              <span className="classroom-summary-value">{board.partial}</span>
              <span className="classroom-summary-label">Partial</span>
            </div>
            <div className="classroom-summary-tile tile-absent">
              <span className="classroom-summary-value">{board.pending}</span>
              <span className="classroom-summary-label">Pending</span>
            </div>
          </div>
          <p className="classroom-hint">
            ₹{board.totalCollected} collected{board.totalExpected > 0 ? ` of ₹${board.totalExpected} expected` : ''} this month.
          </p>

          {board.perStudent.length === 0 && (
            <div className="classroom-empty">
              <span className="classroom-empty-icon" aria-hidden="true"><Wallet size={22} strokeWidth={1.8} /></span>
              <p className="library-empty-title">No active students</p>
              <p className="library-empty-hint">Add students to this class first, from the Students tab.</p>
            </div>
          )}

          {board.perStudent.length > 0 && (
            <ul className="classroom-att-list">
              {board.perStudent.map((s) => {
                const draft = drafts[s.studentId] ?? '';
                const draftAmount = draft.trim() === '' ? 0 : Number(draft);
                const dirty = draftAmount !== (s.amount || 0);
                return (
                  <li key={s.studentId} className="classroom-att-row">
                    <div className="classroom-att-info">
                      <span className="classroom-att-name">{s.name}</span>
                      {s.rollNumber && <span className="classroom-att-roll">Roll {s.rollNumber}</span>}
                    </div>
                    <div className="classroom-att-actions">
                      <span className={`classroom-att-btn ${s.status} active`} aria-hidden="true">
                        {feeBadgeText(s)}
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        className="classroom-fee-amount-input"
                        value={draft}
                        disabled={savingId === s.studentId}
                        aria-label={`Amount paid by ${s.name}`}
                        onChange={(e) => setDrafts((d) => ({ ...d, [s.studentId]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        title="Save amount paid"
                        aria-label={`Save amount paid for ${s.name}`}
                        disabled={savingId === s.studentId || !dirty || draftAmount < 0 || !Number.isInteger(draftAmount)}
                        onClick={() => requestSave(s, draftAmount)}
                      >
                        <Check size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <ConfirmDialog
        open={overpayment !== null}
        title="Amount is more than the fee"
        body={
          overpayment?.expectedAmount != null
            ? `${overpayment.name}'s fee for ${formatMonthLabel(period)} is ₹${overpayment.expectedAmount}. You entered ₹${overpayment.amount}, which is ₹${overpayment.amount - overpayment.expectedAmount} more.`
            : ''
        }
        confirmLabel="Save anyway"
        onConfirm={() => {
          if (overpayment) save(overpayment.studentId, overpayment.amount);
          setOverpayment(null);
        }}
        onCancel={() => setOverpayment(null)}
      />
    </div>
  );
}
