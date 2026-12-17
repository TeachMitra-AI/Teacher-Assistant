// The type-to-confirm guard: when the confirm button enables, and that callers without it are unaffected.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmDialog from './ConfirmDialog';

const onConfirm = vi.fn();

function dialog(open: boolean, requireText?: string) {
  return (
    <ConfirmDialog open={open} title="Sure?" body="Body" requireText={requireText} onConfirm={onConfirm} onCancel={() => {}} />
  );
}

const confirmButton = () => screen.getByRole('button', { name: 'Confirm' });

describe('ConfirmDialog requireText', () => {
  test('without it there is no text box and confirm is enabled', () => {
    render(dialog(true));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(confirmButton()).toBeEnabled();
  });

  test('confirm stays disabled until the word matches, and Enter never confirms', async () => {
    onConfirm.mockClear();
    const user = userEvent.setup();
    render(dialog(true, 'DELETE'));
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    await user.type(screen.getByRole('textbox'), 'DELET{Enter}');
    expect(confirmButton()).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'E{Enter}');
    expect(confirmButton()).toBeEnabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('ignores case and surrounding spaces', async () => {
    const user = userEvent.setup();
    render(dialog(true, 'DELETE'));
    await user.type(screen.getByRole('textbox'), '  delete ');
    expect(confirmButton()).toBeEnabled();
  });

  test('reopening starts empty', async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog(true, 'DELETE'));
    await user.type(screen.getByRole('textbox'), 'DELETE');
    rerender(dialog(false, 'DELETE'));
    rerender(dialog(true, 'DELETE'));
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(confirmButton()).toBeDisabled();
  });
});
