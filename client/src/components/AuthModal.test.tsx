import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import AuthModal from './AuthModal';

vi.mock('../auth', () => ({
  useAuth: () => ({ login: vi.fn(), register: vi.fn(), loginWithGoogle: vi.fn() }),
}));
vi.mock('@react-oauth/google', () => ({ GoogleLogin: () => null }));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(cleanup);

// A page-like parent: the modal's siblings are "the page behind it".
function Harness({ initiallyOpen = false, onClose = () => {} }: { initiallyOpen?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <MemoryRouter>
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Open sign in
        </button>
        <main>
          <a href="#x">Behind the modal</a>
        </main>
        <AuthModal
          open={open}
          mode="login"
          theme="light"
          onClose={() => {
            setOpen(false);
            onClose();
          }}
        />
      </div>
    </MemoryRouter>
  );
}

describe('AuthModal accessibility', () => {
  it('is inert and hidden from assistive tech while closed, so its Close button is unreachable', () => {
    const { container } = render(<Harness />);
    const overlay = container.querySelector('.auth-modal-overlay')!;
    expect(overlay).toHaveAttribute('inert');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
  });

  it('moves focus to the dialog on open and makes the page behind it inert', () => {
    const { container } = render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open sign in' });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    expect(container.querySelector('.auth-modal-overlay')).not.toHaveAttribute('inert');
    expect(opener).toHaveAttribute('inert');
    expect(container.querySelector('main')).toHaveAttribute('inert');
  });

  it('names the dialog from the visible mode, and follows the tab switch', () => {
    render(<Harness initiallyOpen />);
    expect(screen.getByRole('dialog', { name: /welcome back/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('dialog', { name: /create your teacher account/i })).toBeInTheDocument();
  });

  it('keeps Tab inside the dialog, wrapping at both ends', () => {
    render(<Harness initiallyOpen />);
    const dialog = screen.getByRole('dialog');
    const close = screen.getByRole('button', { name: 'Close' });
    const tabbable = Array.from(
      dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])'),
    );
    const last = tabbable[tabbable.length - 1];

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('closes on Escape, lifts the inert state and returns focus to the opener', () => {
    const onClose = vi.fn();
    const { container } = render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open sign in' });
    opener.focus();
    fireEvent.click(opener);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container.querySelector('main')).not.toHaveAttribute('inert');
    expect(container.querySelector('.auth-modal-overlay')).toHaveAttribute('inert');
    expect(opener).toHaveFocus();
  });

  it('returns focus to the fallback when the opener has been removed', () => {
    const fallback = createRef<HTMLButtonElement>();
    function Menu() {
      const [menu, setMenu] = useState(true);
      const [open, setOpen] = useState(false);
      return (
        <MemoryRouter>
          <div>
            <button type="button" ref={fallback}>
              Menu toggle
            </button>
            {menu && (
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setOpen(true);
                }}
              >
                Get Started
              </button>
            )}
            <AuthModal open={open} mode="register" theme="light" onClose={() => setOpen(false)} returnFocusRef={fallback} />
          </div>
        </MemoryRouter>
      );
    }
    render(<Menu />);
    const start = screen.getByRole('button', { name: 'Get Started' });
    start.focus();
    fireEvent.click(start);
    expect(screen.getByRole('dialog')).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(fallback.current).toHaveFocus();
  });
});
