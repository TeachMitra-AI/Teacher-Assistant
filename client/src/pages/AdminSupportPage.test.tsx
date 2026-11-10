// Support Inbox filters: the six controls keep their accessible names and behavior, the container carries the mobile
// stacking hook, and the ticket table stays an ordinary scrolling table (not the Manage stacked-card layout).
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminSupportPage from './AdminSupportPage';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/AdminTabs', () => ({ default: () => null }));

vi.mock('../lib/adminSupport', () => ({
  listSupportTickets: vi.fn(() => Promise.resolve({ items: [], total: 0, page: 1, limit: 25 })),
  getSupportTicketStats: vi.fn(() => Promise.resolve({ open: 0, today: 0, bugs: 0, feedback: 0 })),
}));
vi.mock('../lib/admin', () => ({
  listAdminSchools: vi.fn(() => Promise.resolve({ items: [{ id: 's1', name: 'Rampur School', code: 'RAMPUR03', users: 1 }], total: 1, page: 1, limit: 100 })),
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/support']}>
      <AdminSupportPage preferences={{} as never} />
    </MemoryRouter>
  );
}

describe('AdminSupportPage — filters', () => {
  test('renders all six filters plus search, and marks the filter container for mobile stacking', async () => {
    const { container } = renderPage();
    await screen.findByText('No tickets yet.');

    expect(screen.getByRole('searchbox', { name: 'Search support tickets' })).toBeInTheDocument();
    for (const name of ['Filter by status', 'Filter by type', 'Filter by category', 'Filter by school']) {
      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
    }
    expect(screen.getByLabelText('From date')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('To date')).toHaveAttribute('type', 'date');

    expect(container.querySelector('.table-filters.table-filters-stack')).not.toBeNull();
    // The ticket table keeps its own scrolling wrapper; only the Manage tables are stacked cards.
    expect(container.querySelector('table.data-table')).not.toBeNull();
    expect(container.querySelector('.data-table-stack')).toBeNull();
  });

  test('Category is disabled until a Type is chosen, and clears when Type changes', async () => {
    renderPage();
    await screen.findByText('No tickets yet.');

    const type = screen.getByRole('combobox', { name: 'Filter by type' });
    const category = screen.getByRole('combobox', { name: 'Filter by category' }) as HTMLSelectElement;
    expect(category).toBeDisabled();

    await userEvent.selectOptions(type, 'bug');
    expect(category).toBeEnabled();
    await userEvent.selectOptions(category, category.options[1].value);
    expect(category.value).not.toBe('');

    await userEvent.selectOptions(type, 'feedback');
    expect(category.value).toBe('');
  });

  test('an empty inbox says so; once a filter is set the empty message says nothing matches', async () => {
    renderPage();
    await screen.findByText('No tickets yet.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filter by type' }), 'bug');
    expect(await screen.findByText('No tickets match your search or filters.')).toBeInTheDocument();
  });
});
