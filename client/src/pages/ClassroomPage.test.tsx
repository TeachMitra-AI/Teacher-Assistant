// A load failure must offer a "Try again" action that re-runs the load, clears the error and shows the result. The retry UI
// lives in the child ClassList, wired to ClassroomPage's `load` via `onRetry`.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ClassroomPage from './ClassroomPage';
import { ApiError } from '../api';
import * as classroomApi from '../lib/classroomApi';
import type { SchoolClass } from '../types';

vi.mock('../components/TopBar', () => ({ default: () => null }));
const { show } = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show }) }));

vi.mock('../lib/classroomApi', async (importOriginal) => {
  const actual = await importOriginal<typeof classroomApi>();
  return { ...actual, listClasses: vi.fn(), createClass: vi.fn(), updateClass: vi.fn(), archiveClass: vi.fn() };
});

const mockedApi = vi.mocked(classroomApi);

function schoolClass(overrides: Partial<SchoolClass> = {}): SchoolClass {
  return {
    id: 'c1', name: '7th Grade', grade: '7', section: 'A', feeAmount: 500,
    archived: false, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...overrides,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/classroom']}>
      <ClassroomPage preferences={{} as never} />
    </MemoryRouter>
  );
}

describe('ClassroomPage / ClassList — load failure retry', () => {
  test('a load failure shows a "Try again" button; clicking it re-loads and clears the error on success', async () => {
    mockedApi.listClasses.mockRejectedValueOnce(new ApiError('Could not load your classes.', 500));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load your classes.');
    expect(mockedApi.listClasses).toHaveBeenCalledTimes(1);

    mockedApi.listClasses.mockResolvedValueOnce([schoolClass({ name: 'Recovered Class' })]);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Recovered Class')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mockedApi.listClasses).toHaveBeenCalledTimes(2);
  });
});

describe('ClassroomPage — class save errors', () => {
  const message = 'A class named "7th Grade" with this grade and section already exists.';

  test('a rejected create shows in the form, not in a toast', async () => {
    mockedApi.listClasses.mockResolvedValueOnce([]);
    mockedApi.createClass.mockRejectedValueOnce(new ApiError(message, 409));
    renderPage();

    await userEvent.type(await screen.findByRole('textbox', { name: 'New class name' }), '7th Grade');
    await userEvent.click(screen.getByRole('button', { name: 'Add class' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(show).not.toHaveBeenCalled();
  });

  test('a successful create and edit are confirmed in the form, without a toast', async () => {
    show.mockClear();
    mockedApi.listClasses.mockResolvedValueOnce([]);
    mockedApi.createClass.mockResolvedValueOnce(schoolClass());
    mockedApi.updateClass.mockResolvedValueOnce(schoolClass());
    renderPage();

    await userEvent.type(await screen.findByRole('textbox', { name: 'New class name' }), '7th Grade');
    await userEvent.click(screen.getByRole('button', { name: 'Add class' }));
    expect(await screen.findByText('Class created')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Rename 7th Grade' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getAllByRole('status').some((el) => el.textContent === 'Saved')).toBe(true));
    expect(show).not.toHaveBeenCalled();
  });

  async function archive() {
    await userEvent.click(await screen.findByRole('button', { name: 'Archive 7th Grade' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
  }

  async function restore() {
    await userEvent.click(await screen.findByRole('checkbox', { name: /show archived/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Restore 7th Grade' }));
  }

  const announced = (text: string) => screen.getAllByRole('status').some((el) => el.textContent === text);

  test('an archived class is confirmed on its own card, which can restore it, without a toast', async () => {
    show.mockClear();
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass()]);
    mockedApi.archiveClass.mockResolvedValueOnce(schoolClass({ archived: true }));
    renderPage();
    await archive();

    await waitFor(() => expect(announced('Archived')).toBe(true));
    expect(screen.getByRole('button', { name: 'Restore 7th Grade' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore 7th Grade' })).not.toBeInTheDocument(), { timeout: 4000 });
    expect(show).not.toHaveBeenCalled();
  }, 10000);

  test('a failed archive is explained in the dialog, and cancelling clears it', async () => {
    show.mockClear();
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass()]);
    mockedApi.archiveClass.mockRejectedValueOnce(new ApiError('Could not reach the server.', 500));
    renderPage();
    await archive();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    expect(screen.getByRole('alertdialog')).toContainElement(screen.getByRole('alert'));
    expect(show).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive 7th Grade' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('a successful restore is confirmed on the card, without a toast', async () => {
    show.mockClear();
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass({ archived: true })]);
    mockedApi.updateClass.mockResolvedValueOnce(schoolClass());
    renderPage();
    await restore();

    await waitFor(() => expect(announced('Restored')).toBe(true));
    expect(show).not.toHaveBeenCalled();
  });

  test('a failed restore is explained on the card, without a toast', async () => {
    show.mockClear();
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass({ archived: true })]);
    mockedApi.updateClass.mockRejectedValueOnce(new ApiError(message, 409));
    renderPage();
    await restore();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Restore 7th Grade' }).closest('li')).toContainElement(alert);
    expect(show).not.toHaveBeenCalled();
  });

  const button = (name: string) => screen.getByRole('button', { name });

  async function archiveThenRestore() {
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass()]);
    mockedApi.archiveClass.mockResolvedValueOnce(schoolClass({ archived: true }));
    renderPage();
    await archive();
    await waitFor(() => expect(announced('Archived')).toBe(true));
    expect(button('Rename 7th Grade')).toBeDisabled();
    await userEvent.click(button('Restore 7th Grade'));
  }

  test('restoring a just-archived card keeps it listed until the result shows on it', async () => {
    let finish!: (cls: SchoolClass) => void;
    mockedApi.updateClass.mockReturnValueOnce(new Promise<SchoolClass>((resolve) => { finish = resolve; }));
    await archiveThenRestore();

    expect(button('Restore 7th Grade')).toBeDisabled();
    expect(screen.queryByText('Archived', { selector: '.classroom-badge-archived' })).not.toBeInTheDocument();

    finish(schoolClass());
    await waitFor(() => expect(announced('Restored')).toBe(true));
    expect(button('Rename 7th Grade')).toBeEnabled();
  });

  test('a failed restore of a just-archived card shows on it, and the card leaves with the next action', async () => {
    mockedApi.updateClass.mockRejectedValueOnce(new ApiError(message, 409));
    await archiveThenRestore();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(button('Restore 7th Grade')).toBeEnabled();
    expect(button('Rename 7th Grade')).toBeDisabled();

    mockedApi.createClass.mockResolvedValueOnce(schoolClass({ id: 'c2', name: '8th Grade' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New class name' }), '8th Grade');
    await userEvent.click(button('Add class'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore 7th Grade' })).not.toBeInTheDocument());
  });

  test('other classes cannot be renamed while a save is running', async () => {
    let finish!: (cls: SchoolClass) => void;
    mockedApi.listClasses.mockResolvedValueOnce([schoolClass(), schoolClass({ id: 'c2', name: '8th Grade' })]);
    mockedApi.updateClass.mockReturnValueOnce(new Promise<SchoolClass>((resolve) => { finish = resolve; }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Rename 7th Grade' }));
    await userEvent.click(button('Save'));

    expect(button('Rename 8th Grade')).toBeDisabled();
    finish(schoolClass());
    await waitFor(() => expect(button('Rename 8th Grade')).toBeEnabled());
  });
});
