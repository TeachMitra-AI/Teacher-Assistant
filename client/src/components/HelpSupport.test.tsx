import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { HelpSupportProvider, useHelpSupport } from './HelpSupport';

vi.mock('../auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('./Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../lib/support', () => ({ createSupportTicket: vi.fn(), captureAutoContext: vi.fn() }));

afterEach(cleanup);

function Opener() {
  const { openMenu } = useHelpSupport();
  return (
    <button type="button" onClick={openMenu}>
      open help
    </button>
  );
}

describe('Help & Support dialog visibility', () => {
  it('is inert while closed, so none of its buttons can be focused or read', () => {
    const { container } = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    const overlay = container.querySelector('.help-overlay')!;
    expect(overlay).toHaveAttribute('inert');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
  });

  it('is interactive once opened', () => {
    const { container, getByRole } = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    fireEvent.click(getByRole('button', { name: 'open help' }));
    const overlay = container.querySelector('.help-overlay')!;
    expect(overlay).not.toHaveAttribute('inert');
    expect(overlay).toHaveAttribute('aria-hidden', 'false');
  });
});

describe('Send Feedback', () => {
  function openFeedback() {
    const utils = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    fireEvent.click(utils.getByRole('button', { name: 'open help' }));
    fireEvent.click(utils.getByRole('button', { name: /^Send Feedback/ }));
    return utils;
  }

  it('has no "(optional)" label and starts the counter at 0', () => {
    const { getByText, queryByText } = openFeedback();
    expect(getByText(/Anything you.d like to add\?/)).toBeTruthy();
    expect(queryByText(/optional/i)).toBeNull();
    expect(getByText('0 / 1000')).toBeTruthy();
  });

  it('keeps Send feedback disabled until both a category and text are present', () => {
    const { getByRole, getByLabelText } = openFeedback();
    const submit = getByRole('button', { name: 'Send feedback' });
    expect(submit).toBeDisabled();

    fireEvent.click(getByRole('button', { name: 'Feature request' }));
    expect(submit).toBeDisabled();

    const textarea = getByLabelText(/Anything you.d like to add\?/);
    fireEvent.change(textarea, { target: { value: 'Add dark mode' } });
    expect(submit).not.toBeDisabled();

    fireEvent.change(textarea, { target: { value: '   ' } });
    expect(submit).toBeDisabled();
  });

  it.each(['Feature request', 'Suggestion', 'General feedback', 'Something else'])(
    'requires text for the %s category too',
    (categoryLabel) => {
      const { getByRole, getByLabelText } = openFeedback();
      fireEvent.click(getByRole('button', { name: categoryLabel }));
      const submit = getByRole('button', { name: 'Send feedback' });
      expect(submit).toBeDisabled();

      fireEvent.change(getByLabelText(/Anything you.d like to add\?/), { target: { value: 'Some detail' } });
      expect(submit).not.toBeDisabled();
    },
  );

  it('updates the character counter as text is typed', () => {
    const { getByLabelText, getByText } = openFeedback();
    fireEvent.change(getByLabelText(/Anything you.d like to add\?/), { target: { value: 'hello' } });
    expect(getByText('5 / 1000')).toBeTruthy();
  });
});
