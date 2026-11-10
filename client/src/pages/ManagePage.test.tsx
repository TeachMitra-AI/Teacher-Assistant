// Mobile layout hooks: every Manage table is marked for the stacked-card layout and every data cell carries the label that
// layout shows. The role-based UI (UX gating only; the server enforces the same rules) must be unchanged by that markup.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import ManagePage from './ManagePage';
import { listAdminUsers } from '../lib/admin';
import type { AdminSchool, AdminUser, Role } from '../types';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/AdminTabs', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

let mockRole: Role = 'super_admin';
vi.mock('../auth', () => ({ useAuth: () => ({ user: { id: 'me', role: mockRole } }) }));

const school: AdminSchool = { id: 's1', name: 'Rampur School', code: 'RAMPUR03', district: 'Rampur', users: 4 };
const person: AdminUser = {
  id: 'u1', name: 'Asha Rao', email: 'asha@example.com', role: 'teacher', status: 'active',
  school: 'Rampur School', schoolCode: 'RAMPUR03', lastLogin: null, createdAt: '2026-01-05T00:00:00.000Z',
};
const page = <T,>(items: T[]) => Promise.resolve({ items, total: items.length, page: 1, limit: 25 });

vi.mock('../lib/admin', () => ({
  listAdminSchools: vi.fn(() => page([school])),
  listPendingUsers: vi.fn(() => page([{ ...person, id: 'p1', name: 'Pending Person', email: 'pending@example.com', status: 'pending' }])),
  listAdminUsers: vi.fn(() => page([person])),
  changeUserRole: vi.fn(),
  setAccountStatus: vi.fn(),
  createSchool: vi.fn(),
  decidePendingUser: vi.fn(),
}));

function renderPage() {
  return render(<ManagePage preferences={{} as never} />);
}

describe('ManagePage — stacked mobile tables', () => {
  beforeEach(() => { mockRole = 'super_admin'; });

  test('super_admin: all three tables are stackable and every data cell is labelled', async () => {
    const { container } = renderPage();
    await screen.findByText('Rampur School', { selector: 'td' });
    await screen.findByText('Pending Person');
    await screen.findByText('asha@example.com');

    const tables = container.querySelectorAll('table.data-table.data-table-stack');
    expect(tables).toHaveLength(3);

    const labelsOf = (t: Element) =>
      Array.from(t.querySelectorAll('tbody tr:first-child > td')).map((td) => td.getAttribute('data-label'));
    expect(labelsOf(tables[0])).toEqual(['Name', 'Code', 'District', 'Teachers']);
    expect(labelsOf(tables[1])).toEqual(['Name', 'Email', 'School', 'Requested', 'Decision']);
    expect(labelsOf(tables[2])).toEqual(['Name', 'Email', 'School', 'Role', 'Status', 'Last login']);

    // Super admin keeps the role <select> and the Schools section.
    expect(screen.getByRole('combobox', { name: 'Role for Asha Rao' })).toBeInTheDocument();
  });

  test('every element of the stacked tables carries its explicit ARIA role (display overrides can drop native semantics)', async () => {
    const { container } = renderPage();
    await screen.findByText('Rampur School', { selector: 'td' });
    await screen.findByText('Pending Person');
    await screen.findByText('asha@example.com');

    const expected: Record<string, string> = {
      table: 'table', thead: 'rowgroup', tbody: 'rowgroup', tr: 'row', th: 'columnheader', td: 'cell',
    };
    const tables = container.querySelectorAll('table.data-table-stack');
    expect(tables).toHaveLength(3);
    for (const table of tables) {
      for (const [tag, role] of Object.entries(expected)) {
        const nodes = tag === 'table' ? [table] : Array.from(table.querySelectorAll(tag));
        expect(nodes.length).toBeGreaterThan(0);
        for (const node of nodes) expect(node.getAttribute('role'), `<${tag}>`).toBe(role);
      }
    }
  });

  test('an empty Users list says "No users yet." until a filter is chosen', async () => {
    vi.mocked(listAdminUsers).mockResolvedValueOnce({ items: [], total: 0, page: 1, limit: 25 });
    renderPage();
    expect(await screen.findByText('No users yet.')).toBeInTheDocument();
  });

  test('school_admin: no Schools section or role select, still gets Approve/Reject', async () => {
    mockRole = 'school_admin';
    const { container } = renderPage();
    await screen.findByText('Pending Person');
    await screen.findByText('asha@example.com');

    expect(screen.queryByRole('heading', { name: 'Schools' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Role for/ })).not.toBeInTheDocument();
    const pendingRow = screen.getByText('Pending Person').closest('tr') as HTMLElement;
    expect(within(pendingRow).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(within(pendingRow).getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(container.querySelectorAll('table.data-table-stack')).toHaveLength(2);
  });

  test('resource_person: read-only, no Decision column', async () => {
    mockRole = 'resource_person';
    renderPage();
    await screen.findByText('Pending Person');

    expect(screen.queryByRole('columnheader', { name: 'Decision' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});
