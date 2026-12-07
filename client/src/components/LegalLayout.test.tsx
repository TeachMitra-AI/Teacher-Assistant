import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TermsOfServicePage from '../pages/TermsOfServicePage';
import PrivacyPolicyPage from '../pages/PrivacyPolicyPage';

// jsdom has no IntersectionObserver; the table of contents' scroll-spy needs one to mount.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    disconnect() {}
  },
);

// The sign-in popup pulls in the auth providers; it stays closed here.
vi.mock('./AuthModal', () => ({ default: () => null }));

describe.each([
  ['Terms', TermsOfServicePage],
  ['Privacy', PrivacyPolicyPage],
])('%s page chrome', (_name, Page) => {
  test('signed-out visitors get the public header and footer, with no "Back to app"', () => {
    const { container } = render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    expect(container.querySelector('.home-header')).not.toBeNull();
    expect(container.querySelector('.home-footer')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to app' })).toBeNull();
  });

  test('signed-in users keep the "Back to app" bar and no sign-up actions', () => {
    const { container } = render(
      <MemoryRouter>
        <Page signedIn />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Back to app' })).toBeInTheDocument();
    expect(container.querySelector('.home-header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
  });
});
