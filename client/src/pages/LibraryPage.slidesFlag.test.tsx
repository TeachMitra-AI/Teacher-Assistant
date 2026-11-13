// Teaching Slides, Slice 3: with VITE_SLIDES_ENABLED on, the Library offers a Slides filter chip that lists only decks.
// A separate file because the flag is a module-level constant (config.ts), mocked here for every test in the file.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import LibraryPage from './LibraryPage';
import * as resourcesLib from '../lib/resources';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../auth', () => ({
  useAuth: () => ({ user: { id: 'u1', role: 'teacher', preferences: { onboarding: { dismissedTips: ['library-intro'] } } }, updateUser: vi.fn() }),
}));
vi.mock('../config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config')>();
  return { ...actual, SLIDES_ENABLED: true, LIBRARY_FILTER_TYPES: [...actual.RESOURCE_TYPES, 'slides'] };
});
vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, listResources: vi.fn() };
});

describe('LibraryPage — Slides filter (flag on)', () => {
  test('the Slides chip filters the list to decks', async () => {
    vi.mocked(resourcesLib.listResources).mockResolvedValue([]);
    render(<MemoryRouter><LibraryPage preferences={{} as never} /></MemoryRouter>);

    await userEvent.click(await screen.findByRole('button', { name: /^slides$/i }));

    await waitFor(() => expect(resourcesLib.listResources).toHaveBeenLastCalledWith({ type: 'slides', q: '' }));
    expect(screen.getByRole('button', { name: /^slides$/i })).toHaveAttribute('aria-pressed', 'true');
  });
});
