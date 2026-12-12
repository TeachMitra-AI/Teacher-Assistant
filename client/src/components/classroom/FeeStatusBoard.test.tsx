// The badge shows what was actually paid, and an amount above the fee is only saved after confirmation.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FeeStatusBoard from './FeeStatusBoard';
import * as classroomApi from '../../lib/classroomApi';
import type { ClassFeeStatus } from '../../types';

vi.mock('../Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

vi.mock('../../lib/classroomApi', async (importOriginal) => {
  const actual = await importOriginal<typeof classroomApi>();
  return { ...actual, getFeeStatus: vi.fn(), setFeeAmount: vi.fn() };
});

const mockedApi = vi.mocked(classroomApi);

const BOARD: ClassFeeStatus = {
  period: '2026-12', totalStudents: 2, paid: 0, partial: 1, pending: 1,
  feeAmount: 500, totalCollected: 200, totalExpected: 1000, totalPending: 800,
  perStudent: [
    { studentId: 's1', name: 'Asha', rollNumber: '1', status: 'pending', amount: 0, expectedAmount: 500 },
    { studentId: 's2', name: 'Ben', rollNumber: '2', status: 'partial', amount: 200, expectedAmount: 500 },
  ],
};

async function enterAndSave(amount: string) {
  render(<FeeStatusBoard classId="c1" className="7th Grade" />);
  const input = await screen.findByRole('spinbutton', { name: 'Amount paid by Asha' });
  await userEvent.type(input, amount);
  await userEvent.click(screen.getByRole('button', { name: 'Save amount paid for Asha' }));
  return input;
}

function mockSave(amount: number) {
  mockedApi.setFeeAmount.mockResolvedValueOnce({
    id: 'f1', studentId: 's1', classId: 'c1', period: '2026-12', status: 'paid', amount, expectedAmount: 500, updatedAt: '',
  });
}

describe('FeeStatusBoard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedApi.getFeeStatus.mockResolvedValue(BOARD);
  });

  test('badges show the amount paid and owed, not the monthly fee', async () => {
    render(<FeeStatusBoard classId="c1" className="7th Grade" />);
    expect(await screen.findByText('Partial · Paid ₹200 · Owes ₹300')).toBeInTheDocument();
    expect(screen.getByText('Pending · Owes ₹500')).toBeInTheDocument();
  });

  test('an amount above the fee saves only after "Save anyway"', async () => {
    mockSave(900);
    await enterAndSave('900');

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('is ₹500. You entered ₹900, which is ₹400 more.');
    expect(mockedApi.setFeeAmount).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Save anyway' }));

    expect(mockedApi.setFeeAmount).toHaveBeenCalledTimes(1);
    expect(mockedApi.setFeeAmount).toHaveBeenCalledWith('s1', expect.any(String), 900);
    expect(await screen.findByText('Overpaid · Paid ₹900 (+\u2060₹400)')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('cancelling saves nothing and keeps the typed amount', async () => {
    const input = await enterAndSave('900');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockedApi.setFeeAmount).not.toHaveBeenCalled();
    expect(input).toHaveValue(900);
  });

  test('an amount equal to the fee saves without a dialog', async () => {
    mockSave(500);
    await enterAndSave('500');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockedApi.setFeeAmount).toHaveBeenCalledWith('s1', expect.any(String), 500);
    expect(await screen.findByText('Paid ₹500')).toBeInTheDocument();
  });
});
