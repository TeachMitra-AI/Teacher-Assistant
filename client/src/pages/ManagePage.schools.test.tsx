// Schools table: editing through the add form, and deleting behind a confirmation.
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ManagePage from './ManagePage';
import * as admin from '../lib/admin';
import { ApiError } from '../api';
import type { AdminSchool } from '../types';

const auth = vi.hoisted(() => ({ role: 'super_admin' }));

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/AdminTabs', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../auth', () => ({ useAuth: () => ({ user: { id: 'admin-1', role: auth.role } }) }));
vi.mock('../lib/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof admin>();
  return {
    ...actual,
    listAdminUsers: vi.fn(),
    listPendingUsers: vi.fn(),
    listAdminSchools: vi.fn(),
    createSchool: vi.fn(),
    updateSchool: vi.fn(),
    deleteSchool: vi.fn(),
  };
});

const SCHOOLS: AdminSchool[] = [
  { id: 's1', name: 'Test School', code: 'TEST01', district: 'North', state: null, users: 0, isDefault: false },
  { id: 's2', name: 'Default School', code: 'RAMPUR01', district: null, state: null, users: 3, isDefault: true },
];

function page<T>(items: T[]) {
  return { items, total: items.length, page: 1, limit: 25 };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ManagePage preferences={{} as never} />
    </MemoryRouter>
  );
}

const nameInput = () => screen.getByPlaceholderText('School name');
const codeInput = () => screen.getByPlaceholderText('Code (e.g. RAMPUR03)');
const districtInput = () => screen.getByPlaceholderText('District (optional)');

describe('ManagePage schools — edit and delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.role = 'super_admin';
    vi.mocked(admin.listAdminUsers).mockResolvedValue(page([]));
    vi.mocked(admin.listPendingUsers).mockResolvedValue(page([]));
    vi.mocked(admin.listAdminSchools).mockResolvedValue(page(SCHOOLS));
  });

  test('other admin roles see no schools section', async () => {
    auth.role = 'school_admin';
    renderPage();
    await vi.waitFor(() => expect(admin.listAdminUsers).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Schools' })).not.toBeInTheDocument();
    expect(admin.listAdminSchools).not.toHaveBeenCalled();
  });

  test('the default school can be edited but not deleted, and its code is locked', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Default School' }));

    expect(screen.queryByRole('button', { name: 'Delete Default School' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Test School' })).toBeInTheDocument();
    expect(codeInput()).toHaveAttribute('readonly');
  });

  test('edit fills the form, saves the changes and reloads the tables', async () => {
    vi.mocked(admin.updateSchool).mockResolvedValue();
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Test School' }));

    expect(nameInput()).toHaveValue('Test School');
    expect(nameInput()).toHaveFocus();
    expect(codeInput()).toHaveValue('TEST01');
    expect(codeInput()).not.toHaveAttribute('readonly');

    await userEvent.clear(nameInput());
    await userEvent.type(nameInput(), 'Renamed School');
    await userEvent.clear(districtInput());
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(admin.updateSchool).toHaveBeenCalledWith('s1', {
      name: 'Renamed School', code: 'TEST01', district: undefined, state: undefined,
    });
    expect(admin.createSchool).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Add school' })).toBeInTheDocument();
    expect(nameInput()).toHaveValue('');
    expect(admin.listAdminSchools).toHaveBeenCalledTimes(2);
    expect(admin.listAdminUsers).toHaveBeenCalledTimes(2);
    expect(admin.listPendingUsers).toHaveBeenCalledTimes(2);
  });

  test('cancel returns to an empty add form without saving', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Test School' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Add school' })).toBeInTheDocument();
    expect(nameInput()).toHaveValue('');
    expect(codeInput()).toHaveValue('');
    expect(admin.updateSchool).not.toHaveBeenCalled();
  });

  test('delete asks first, and cancelling deletes nothing', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Test School' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Only a school with no users or other records can be deleted');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(admin.deleteSchool).not.toHaveBeenCalled();
  });

  test('confirming deletes the school and reloads the list', async () => {
    vi.mocked(admin.deleteSchool).mockResolvedValue();
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Test School' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete school' }));

    expect(admin.deleteSchool).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => expect(admin.listAdminSchools).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('a refused delete keeps the dialog open with the reason', async () => {
    vi.mocked(admin.deleteSchool).mockRejectedValue(new ApiError('This school has linked records (users: 2).', 409));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Test School' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete school' }));

    const dialog = screen.getByRole('alertdialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('users: 2');
    expect(admin.listAdminSchools).toHaveBeenCalledTimes(1);
  });

  test('deleting the only row of a later page steps back a page', async () => {
    vi.mocked(admin.listAdminSchools).mockImplementation(async ({ page: n = 1 } = {}) => ({
      items: n === 1 ? [SCHOOLS[1]] : [SCHOOLS[0]], total: 26, page: n, limit: 25,
    }));
    vi.mocked(admin.deleteSchool).mockResolvedValue();
    renderPage();
    await screen.findByText('Default School');
    await userEvent.click(screen.getByRole('button', { name: 'Next page of schools' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Test School' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete school' }));

    await vi.waitFor(() =>
      expect(admin.listAdminSchools).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }))
    );
  });

  test.each(['QA TEST!!', 'DEMO?__-', '<img src=x>', '-ABC', 'ABC_', 'AB', 'A'.repeat(21)])(
    'adding with the code %s shows an error under the field and sends nothing',
    async (bad) => {
      renderPage();
      await screen.findByText('Test School');
      await userEvent.type(nameInput(), 'New School');
      await userEvent.type(codeInput(), bad);
      await userEvent.click(screen.getByRole('button', { name: 'Add school' }));

      expect(screen.getByRole('alert')).toHaveTextContent('School code must be 3 to 20 characters');
      expect(codeInput()).toHaveAttribute('aria-invalid', 'true');
      expect(codeInput()).toHaveAccessibleDescription(/School code must be/);
      expect(admin.createSchool).not.toHaveBeenCalled();
    }
  );

  test('the error clears on typing, and a lower-case valid code is added upper-cased', async () => {
    vi.mocked(admin.createSchool).mockResolvedValue(SCHOOLS[0]);
    renderPage();
    await screen.findByText('Test School');
    await userEvent.type(nameInput(), 'New School');
    await userEvent.click(screen.getByRole('button', { name: 'Add school' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    await userEvent.type(codeInput(), 'lt_ok-01');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add school' }));

    expect(admin.createSchool).toHaveBeenCalledWith(expect.objectContaining({ code: 'LT_OK-01' }));
  });

  test('an edit checks a changed code, and cancel drops the error', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Test School' }));
    await userEvent.clear(codeInput());
    await userEvent.type(codeInput(), 'BAD CODE!');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(admin.updateSchool).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('a school with an older code can be edited without changing it', async () => {
    vi.mocked(admin.listAdminSchools).mockResolvedValue(page([{ ...SCHOOLS[0], code: 'OLD CODE!!' }]));
    vi.mocked(admin.updateSchool).mockResolvedValue();
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Test School' }));
    await userEvent.type(nameInput(), ' Renamed');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(admin.updateSchool).toHaveBeenCalledWith('s1', expect.objectContaining({ code: 'OLD CODE!!' }));
  });
});
