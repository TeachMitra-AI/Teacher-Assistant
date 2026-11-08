// Users table: full last-login timestamp, the map link, and the last-login filter reaching the server query.
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ManagePage from './ManagePage';
import * as admin from '../lib/admin';
import type { AdminUser } from '../types';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/AdminTabs', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../auth', () => ({ useAuth: () => ({ user: { id: 'admin-1', role: 'school_admin' } }) }));
vi.mock('../lib/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof admin>();
  return {
    ...actual,
    listAdminUsers: vi.fn(),
    listPendingUsers: vi.fn(),
    listAdminSchools: vi.fn(),
  };
});

const LOGIN_AT = '2026-11-04T15:42:00.000Z';

function user(overrides: Partial<AdminUser>): AdminUser {
  return {
    id: 'u1', name: 'Located Teacher', email: 'located@example.com', role: 'teacher', status: 'active',
    school: 'Test School', schoolCode: 'TEST01', lastLogin: LOGIN_AT, createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function page(users: AdminUser[]) {
  return { items: users, total: users.length, page: 1, limit: 25 };
}

describe('ManagePage users table — last login', () => {
  beforeEach(() => {
    vi.mocked(admin.listPendingUsers).mockResolvedValue(page([]));
    vi.mocked(admin.listAdminSchools).mockResolvedValue(page([]) as never);
    vi.mocked(admin.listAdminUsers).mockResolvedValue(
      page([
        user({ lastLoginLat: 28.6139, lastLoginLng: 77.209 }),
        user({ id: 'u2', name: 'No Location', email: 'none@example.com', lastLoginLat: null, lastLoginLng: null }),
        user({ id: 'u3', name: 'Never In', email: 'never@example.com', lastLogin: null }),
      ])
    );
  });

  function renderPage() {
    return render(
      <MemoryRouter>
        <ManagePage preferences={{} as never} />
      </MemoryRouter>
    );
  }

  const rowFor = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;

  test('shows the full date and time, not just the date', async () => {
    renderPage();
    const row = await rowFor('Located Teacher');
    // Date and time sit on two lines of one cell, so the column stays narrow.
    expect(within(row).getByText(new Date(LOGIN_AT).toLocaleDateString())).toBeInTheDocument();
    expect(within(row).getByText(new Date(LOGIN_AT).toLocaleTimeString())).toBeInTheDocument();
  });

  test('links to the map only when coordinates exist, otherwise shows a dash', async () => {
    renderPage();
    const located = await rowFor('Located Teacher');
    const link = within(located).getByRole('link', { name: 'View on map' });
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=28.6139,77.209');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    const none = await rowFor('No Location');
    expect(within(none).queryByRole('link', { name: 'View on map' })).not.toBeInTheDocument();
    expect(within(none).getByText('—')).toBeInTheDocument();

    expect(within(await rowFor('Never In')).getByText('Never')).toBeInTheDocument();
  });

  test('choosing a last-login filter re-queries the server with it', async () => {
    renderPage();
    await screen.findByText('Located Teacher');
    await userEvent.selectOptions(screen.getByLabelText('Filter users by last login'), 'inactive30');

    await vi.waitFor(() =>
      expect(vi.mocked(admin.listAdminUsers)).toHaveBeenLastCalledWith(
        expect.objectContaining({ lastLogin: 'inactive30', page: 1 })
      )
    );
  });
});
