import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeachingContextMenu from './TeachingContextMenu';
import { GRADES } from '../config';

function setup(resetProps: { hasDefaults?: boolean; isAtDefaults?: boolean } = {}) {
  const onContextChange = vi.fn();
  const onReset = vi.fn();
  render(
    <>
      <TeachingContextMenu
        language="en"
        onLanguageChange={vi.fn()}
        context={{ grade: '', subject: '', classroomType: '', issueType: '' }}
        onContextChange={onContextChange}
        hasDefaults={resetProps.hasDefaults ?? true}
        isAtDefaults={resetProps.isAtDefaults ?? true}
        onReset={onReset}
      />
      <button type="button">Outside</button>
    </>,
  );
  return { user: userEvent.setup(), onContextChange, onReset };
}

const trigger = () => screen.getByRole('button', { name: 'Teaching context' });
const panel = () => screen.queryByRole('dialog', { name: 'Teaching context' });
const closeButton = () => screen.getByRole('button', { name: 'Close teaching context' });

describe('TeachingContextMenu', () => {
  test('the X closes the panel', async () => {
    const { user } = setup();
    await user.click(trigger());
    await user.click(closeButton());
    expect(panel()).toBeNull();
  });

  test('a field change applies immediately and the X does not undo it', async () => {
    const { user, onContextChange } = setup();
    await user.click(trigger());
    await user.selectOptions(screen.getByLabelText('Grade'), GRADES[0]);
    expect(onContextChange).toHaveBeenCalledWith('grade', GRADES[0]);

    await user.click(closeButton());
    expect(onContextChange).toHaveBeenCalledTimes(1);
  });

  test('Escape and an outside click still close the panel', async () => {
    const { user } = setup();
    await user.click(trigger());
    await user.keyboard('{Escape}');
    expect(panel()).toBeNull();

    await user.click(trigger());
    await user.click(screen.getByRole('button', { name: 'Outside' }));
    expect(panel()).toBeNull();
  });

  test('at the defaults, the reset is inactive but stays focusable', async () => {
    const { user, onReset } = setup({ hasDefaults: true, isAtDefaults: true });
    await user.click(trigger());

    expect(screen.getByRole('status')).toHaveTextContent('Using your defaults');
    const reset = screen.getByRole('button', { name: 'Reset to my defaults' });
    expect(reset).toHaveAttribute('aria-disabled', 'true');
    expect(reset).toBeEnabled();

    await user.click(reset);
    expect(onReset).not.toHaveBeenCalled();
  });

  test('away from the defaults, the reset fires and the panel stays open', async () => {
    const { user, onReset } = setup({ hasDefaults: true, isAtDefaults: false });
    await user.click(trigger());

    expect(screen.getByRole('status')).toHaveTextContent('Custom for this chat');
    const reset = screen.getByRole('button', { name: 'Reset to my defaults' });
    expect(reset).toHaveAttribute('aria-disabled', 'false');

    await user.click(reset);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(panel()).not.toBeNull();
  });

  test('with no saved defaults, it offers to clear instead of claiming a default exists', async () => {
    const { user, onReset } = setup({ hasDefaults: false, isAtDefaults: false });
    await user.click(trigger());

    expect(screen.getByRole('status')).toHaveTextContent('Custom for this chat');
    expect(screen.queryByRole('button', { name: 'Reset to my defaults' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear selections' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  test('with no saved defaults and nothing selected, clearing is inactive', async () => {
    const { user, onReset } = setup({ hasDefaults: false, isAtDefaults: true });
    await user.click(trigger());

    expect(screen.getByRole('status')).toHaveTextContent('No saved defaults. Add them in Settings.');
    const clear = screen.getByRole('button', { name: 'Clear selections' });
    expect(clear).toHaveAttribute('aria-disabled', 'true');

    await user.click(clear);
    expect(onReset).not.toHaveBeenCalled();
  });
});
