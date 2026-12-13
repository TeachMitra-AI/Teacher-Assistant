// The monthly fee limit is shown on both class forms, and a bad fee is flagged on the field instead of being sent.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ClassList from './ClassList';
import type { SchoolClass } from '../../types';

const CLASS: SchoolClass = {
  id: 'c1', name: '7th Grade', grade: '7', section: 'A', feeAmount: 500, archived: false, createdAt: '', updatedAt: '',
};

const INVALID = [
  ['1000001', 'Monthly fee can be at most ₹10,00,000'],
  ['999999999999999999999999', 'Monthly fee can be at most ₹10,00,000'],
  ['1e7', 'Monthly fee can be at most ₹10,00,000'],
  ['-5', "Monthly fee can't be negative"],
  ['500.5', 'Monthly fee must be a whole number of rupees'],
];

function renderList() {
  const onCreate = vi.fn().mockResolvedValue(null);
  const onUpdate = vi.fn().mockResolvedValue(null);
  render(
    <ClassList
      classes={[CLASS]} loading={false} error="" selectedId={null} showArchived={false} creating={false}
      onToggleShowArchived={vi.fn()} onSelect={vi.fn()} onCreate={onCreate} onUpdate={onUpdate}
      onArchiveToggle={vi.fn()} onRetry={vi.fn()}
    />,
  );
  return { onCreate, onUpdate };
}

async function replace(input: HTMLElement, value: string) {
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

describe('ClassList monthly fee', () => {
  test('shows the maximum on the create form and the edit row', async () => {
    renderList();
    expect(screen.getByText('Maximum ₹10,00,000')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    expect(screen.getAllByText('Maximum ₹10,00,000')).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each(INVALID)('create: %s is flagged on the field and not sent', async (value, message) => {
    const { onCreate } = renderList();
    const name = screen.getByRole('textbox', { name: 'New class name' });
    await userEvent.type(name, 'Class 5-A');
    const fee = screen.getByRole('spinbutton', { name: 'New class monthly fee amount' });
    await userEvent.type(fee, value);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(fee).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Add class' })).toBeDisabled();
    await userEvent.type(name, '{Enter}');
    expect(onCreate).not.toHaveBeenCalled();
    expect(name).toHaveValue('Class 5-A');
  });

  test('create: fixing the value clears the error and submits', async () => {
    const { onCreate } = renderList();
    await userEvent.type(screen.getByRole('textbox', { name: 'New class name' }), 'Class 5-A');
    const fee = screen.getByRole('spinbutton', { name: 'New class monthly fee amount' });
    await userEvent.type(fee, '1000001');
    await replace(fee, '1000000');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add class' }));
    expect(onCreate).toHaveBeenCalledWith({ name: 'Class 5-A', grade: undefined, section: undefined, feeAmount: 1000000 });
  });

  test.each(INVALID)('edit: %s is flagged on the field and not sent', async (value, message) => {
    const { onUpdate } = renderList();
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await replace(screen.getByRole('spinbutton', { name: 'Edit class monthly fee amount' }), value);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await userEvent.click(save);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  test('edit: cancelling drops the bad value, and clearing the fee still saves null', async () => {
    const { onUpdate } = renderList();
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await replace(screen.getByRole('spinbutton', { name: 'Edit class monthly fee amount' }), '1000001');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));

    const fee = screen.getByRole('spinbutton', { name: 'Edit class monthly fee amount' });
    expect(fee).toHaveValue(500);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.clear(fee);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onUpdate).toHaveBeenCalledWith('c1', { name: '7th Grade', grade: '7', section: 'A', feeAmount: null });
  });
});

const DUPLICATE = { status: 409, message: 'A class named "7th Grade" with this grade and section already exists.' };
const FEE_REJECTED = { status: 400, message: 'Monthly fee can be at most ₹10,00,000' };
const OFFLINE = { status: 0, message: 'Network error. Please check your connection.' };

// Each failure with the input it marks (none for a general one) and an edit that clears it.
const FAILURES = [
  ['a duplicate', DUPLICATE, 'name', 'grade'],
  ['a server fee rejection', FEE_REJECTED, 'monthly fee amount', 'monthly fee amount'],
  ['any other failure', OFFLINE, null, 'section'],
] as const;

describe('ClassList save errors', () => {
  test.each(FAILURES)('create: %s shows inside the form and clears on edit', async (_, failure, marked, edited) => {
    const { onCreate } = renderList();
    onCreate.mockResolvedValueOnce(failure);
    const name = screen.getByRole('textbox', { name: 'New class name' });
    await userEvent.type(name, '7th Grade');
    await userEvent.click(screen.getByRole('button', { name: 'Add class' }));

    expect(screen.getByRole('alert')).toHaveTextContent(failure.message);
    expect(name).toHaveValue('7th Grade');
    expect(screen.getByRole('button', { name: 'Add class' })).toBeEnabled();
    if (marked) expect(screen.getByLabelText(`New class ${marked}`)).toHaveAttribute('aria-invalid', 'true');
    else expect(screen.getByRole('alert')).toHaveClass('classroom-form-error');

    await userEvent.type(screen.getByLabelText(`New class ${edited}`), '1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each(FAILURES)('edit: %s shows in the row, which stays open, and clears on edit', async (_, failure, marked, edited) => {
    const { onUpdate } = renderList();
    onUpdate.mockResolvedValueOnce(failure);
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent(failure.message);
    expect(screen.getByRole('textbox', { name: 'Edit class name' })).toHaveValue('7th Grade');
    if (marked) expect(screen.getByLabelText(`Edit class ${marked}`)).toHaveAttribute('aria-invalid', 'true');
    else expect(screen.getByRole('alert')).toHaveClass('classroom-form-error');

    await userEvent.type(screen.getByLabelText(`Edit class ${edited}`), '1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('cancelling an edit drops its error, and a duplicate survives a fee edit', async () => {
    const { onUpdate } = renderList();
    onUpdate.mockResolvedValueOnce(DUPLICATE);
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.type(screen.getByLabelText('Edit class monthly fee amount'), '1');
    expect(screen.getByRole('alert')).toHaveTextContent(DUPLICATE.message);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('ClassList success messages', () => {
  afterEach(() => vi.useRealTimers());

  async function addClass() {
    fireEvent.change(screen.getByRole('textbox', { name: 'New class name' }), { target: { value: 'Class 5-A' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add class' })); });
  }

  async function saveEdit() {
    fireEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
  }

  const announced = (message: string) => screen.getAllByRole('status').filter((el) => el.textContent === message);

  test.each([
    ['a create', 'Class created', addClass],
    ['an edit', 'Saved', saveEdit],
  ])('%s is confirmed in place, then the message goes away', async (_, message, submit) => {
    vi.useFakeTimers();
    renderList();
    await submit();

    expect(announced(message)).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  test('"Saved" does not become part of the card button\'s name', async () => {
    renderList();
    await saveEdit();
    expect(screen.getByRole('button', { name: /^7th Grade/ })).not.toHaveAccessibleName(/Saved/);
  });

  test('a failed create after a successful one shows only the error', async () => {
    const { onCreate } = renderList();
    await addClass();
    onCreate.mockResolvedValueOnce({ status: 0, message: 'Network error. Please check your connection.' });
    await addClass();

    expect(screen.getByRole('alert')).toHaveTextContent('Network error');
    expect(screen.queryByText('Class created')).not.toBeInTheDocument();
  });

  test('reopening the edit row removes "Saved"', async () => {
    renderList();
    await saveEdit();
    fireEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });
});
