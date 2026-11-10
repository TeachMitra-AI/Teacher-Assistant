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
