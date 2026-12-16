// Users table: the status filter offers Suspended and sends it to the server query.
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

const SUSPENDED: AdminUser = {
  id: 'u1', name: 'Paused Teacher', email: 'paused@example.com', role: 'teacher', status: 'suspended',
  school: 'Test School', schoolCode: 'TEST01', lastLogin: null, createdAt: '2026-01-01T00:00:00.000Z',
};

function page(users: AdminUser[]) {
  return { items: users, total: users.length, page: 1, limit: 25 };
}

describe('ManagePage users table: status filter', () => {
  beforeEach(() => {
    vi.mocked(admin.listPendingUsers).mockResolvedValue(page([]));
    vi.mocked(admin.listAdminSchools).mockResolvedValue(page([]) as never);
    vi.mocked(admin.listAdminUsers).mockResolvedValue(page([SUSPENDED]));
  });

  test('offers Suspended, re-queries with it, and badges the row to match', async () => {
    render(
      <MemoryRouter>
        <ManagePage preferences={{} as never} />
      </MemoryRouter>
    );
    await screen.findByText('Paused Teacher');

    const select = screen.getByLabelText('Filter users by status');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'All statuses', 'Active', 'Pending', 'Rejected', 'Suspended',
    ]);

    await userEvent.selectOptions(select, 'suspended');
    await vi.waitFor(() =>
      expect(vi.mocked(admin.listAdminUsers)).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'suspended', page: 1 })
      )
    );

    const row = (await screen.findByText('Paused Teacher')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Suspended')).toHaveClass('status-pill', 'status-suspended');
  });
});
