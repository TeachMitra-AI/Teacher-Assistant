// Component tests for the Fees screen (§14, §23 — the amount-entry/save
// interaction is the highest-risk part of this screen, mirroring
// MarkAttendanceScreen.test.tsx's coverage shape for Attendance).
// api/classroomApi.ts is mocked.
import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { ThemeProvider } from '../../../../theme/ThemeContext';
import { ApiError } from '../../../../api/client';
import { FeeStatusScreen } from '../FeeStatusScreen';
import { currentMonthString } from '../../../../lib/classroomDate';
import type { ClassFeeStatus } from '../../../../types';

const PERIOD = currentMonthString();

jest.mock('../../../../api/classroomApi', () => ({
  getFeeStatus: jest.fn(),
  setFeeAmount: jest.fn(),
}));
const { getFeeStatus, setFeeAmount } = jest.requireMock('../../../../api/classroomApi') as {
  getFeeStatus: jest.Mock;
  setFeeAmount: jest.Mock;
};

function renderScreen() {
  return render(
    <ThemeProvider>
      <FeeStatusScreen classId="c1" />
    </ThemeProvider>
  );
}

const BOARD_RESPONSE: ClassFeeStatus = {
  period: PERIOD,
  totalStudents: 2,
  paid: 0,
  partial: 0,
  pending: 2,
  feeAmount: 500,
  totalCollected: 0,
  totalExpected: 1000,
  totalPending: 1000,
  perStudent: [
    { studentId: 's1', name: 'Asha', rollNumber: '1', status: 'pending', amount: 0, expectedAmount: 500, appliedAmount: 0, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 0 },
    { studentId: 's2', name: 'Ben', rollNumber: '2', status: 'partial', amount: 200, expectedAmount: 500, appliedAmount: 200, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 0 },
  ],
};

describe('FeeStatusScreen', () => {
  beforeEach(() => {
    getFeeStatus.mockReset();
    setFeeAmount.mockReset();
  });

  it('shows a loading state, then the per-student list with status badges', async () => {
    let resolveLoad!: (v: ClassFeeStatus) => void;
    getFeeStatus.mockReturnValueOnce(new Promise((r) => { resolveLoad = r; }));
    await act(async () => {
      renderScreen();
    });

    expect(screen.getByText('Loading fee status…')).toBeTruthy();
    await act(async () => {
      resolveLoad(BOARD_RESPONSE);
    });

    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());
    expect(screen.getByTestId('fee-status-s1').props.children).toBe('Pending · Owes ₹500');
    expect(screen.getByTestId('fee-status-s2').props.children).toBe('Partial · Paid ₹200 · Owes ₹300');
  });

  it('the save button stays disabled until the draft amount actually changes', async () => {
    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());

    expect(screen.getByTestId('fee-save-s1').props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(screen.getByTestId('fee-amount-input-s1'), '500');
    expect(screen.getByTestId('fee-save-s1').props.accessibilityState?.disabled).toBe(false);

    expect(setFeeAmount).not.toHaveBeenCalled();
  });

  it('saving PATCHes the new amount and merges the derived status back in, disabling Save again', async () => {
    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('fee-amount-input-s1'), '500');
    setFeeAmount.mockResolvedValueOnce({
      id: 'f1', studentId: 's1', classId: 'c1', period: PERIOD, status: 'paid', amount: 500, expectedAmount: 500,
      appliedAmount: 500, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 0, updatedAt: '',
    });

    await fireEvent.press(screen.getByTestId('fee-save-s1'));

    expect(setFeeAmount).toHaveBeenCalledTimes(1);
    expect(setFeeAmount).toHaveBeenCalledWith('s1', PERIOD, 500);

    await waitFor(() => expect(screen.getByTestId('fee-status-s1').props.children).toBe('Paid ₹500'));
    expect(screen.getByTestId('fee-save-s1').props.accessibilityState?.disabled).toBe(true);
    // Paid count in the summary strip reflects the merge, not a re-fetch.
    expect(getFeeStatus).toHaveBeenCalledTimes(1);
  });

  it('asks before saving an amount above the fee, and saves only on "Save anyway" — then shows Paid since the excess carries forward (issue #44)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('fee-amount-input-s1'), '900');
    await fireEvent.press(screen.getByTestId('fee-save-s1'));

    expect(alert).toHaveBeenCalledTimes(1);
    const [, message, buttons] = alert.mock.calls[0];
    expect(message).toContain('is ₹500. You entered ₹900, which is ₹400 more.');
    expect(buttons?.map((b) => b.text)).toEqual(['Cancel', 'Save anyway']);
    // Nothing is sent while the question is open, and Cancel has no handler to send it.
    expect(setFeeAmount).not.toHaveBeenCalled();
    expect(buttons?.[0].onPress).toBeUndefined();

    setFeeAmount.mockResolvedValueOnce({
      id: 'f1', studentId: 's1', classId: 'c1', period: PERIOD, status: 'paid', amount: 900, expectedAmount: 500,
      appliedAmount: 500, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 0, updatedAt: '',
    });
    await act(async () => {
      buttons?.[1].onPress?.();
    });

    expect(setFeeAmount).toHaveBeenCalledWith('s1', PERIOD, 900);
    await waitFor(() => expect(screen.getByTestId('fee-status-s1').props.children).toBe('Paid ₹500'));
    alert.mockRestore();
  });

  it('still shows Overpaid, with only the un-absorbed remainder, once an excess exceeds the 12-month carry-forward cap', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('fee-amount-input-s1'), '999999');
    await fireEvent.press(screen.getByTestId('fee-save-s1'));
    const [, , buttons] = alert.mock.calls[0];

    // 999,999 against a 500 fee: rawExcess 999,499, cap 12 * 500 = 6,000, overflow 993,499.
    setFeeAmount.mockResolvedValueOnce({
      id: 'f1', studentId: 's1', classId: 'c1', period: PERIOD, status: 'paid', amount: 999999, expectedAmount: 500,
      appliedAmount: 500, carriedInAmount: 0, carriedInFrom: null, overflowAmount: 993499, updatedAt: '',
    });
    await act(async () => {
      buttons?.[1].onPress?.();
    });

    await waitFor(() => expect(screen.getByTestId('fee-status-s1').props.children).toBe('Overpaid · Paid ₹999999 (+₹993499)'));
    alert.mockRestore();
  });

  it('shows an inline error and leaves the draft untouched when the save fails', async () => {
    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('fee-amount-input-s1'), '500');
    setFeeAmount.mockRejectedValueOnce(new ApiError('Could not reach the server.', 0));

    await fireEvent.press(screen.getByTestId('fee-save-s1'));

    await waitFor(() => expect(screen.getByText('Could not reach the server.')).toBeTruthy());
    // Still pending — the failed save never touched local state.
    expect(screen.getByTestId('fee-status-s1').props.children).toBe('Pending · Owes ₹500');
    expect(screen.getByTestId('fee-save-s1').props.accessibilityState?.disabled).toBe(false);
  });

  it('shows an inline error with a working retry when the initial load fails', async () => {
    getFeeStatus.mockRejectedValueOnce(new ApiError('Could not reach the server.', 0));
    await act(async () => {
      renderScreen();
    });
    await waitFor(() => expect(screen.getByText('Could not reach the server.')).toBeTruthy());

    getFeeStatus.mockResolvedValueOnce(BOARD_RESPONSE);
    await fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Asha')).toBeTruthy());
  });
});
