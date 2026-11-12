// A load failure must offer a "Try again" action that re-runs the load, clears the error and shows the result, not a static
// message with no way forward short of a reload.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import LibraryPage from './LibraryPage';
import { ApiError } from '../api';
import * as resourcesLib from '../lib/resources';
import * as slidesLib from '../lib/slides';

vi.mock('../lib/slides', async (importOriginal) => {
  const actual = await importOriginal<typeof slidesLib>();
  // parseDeck wraps the real one so a test can count how often the page parses decks.
  return { ...actual, parseDeck: vi.fn(actual.parseDeck) };
});

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

vi.mock('../auth', () => ({
  useAuth: () => ({
    user: {
      id: 'u1', name: 'Demo Teacher', email: 't@example.com', role: 'teacher',
      school: { id: 's1', name: 'Test School', code: 'TS01' },
      // Dismissed so the onboarding tip banner doesn't add noise to this test.
      preferences: { onboarding: { dismissedTips: ['library-intro'] } },
    },
    updateUser: vi.fn(),
  }),
}));

// Slides filter pinned off (flag-on case: LibraryPage.slidesFlag.test.tsx), so a local client/.env can't change results.
vi.mock('../config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config')>();
  return { ...actual, SLIDES_ENABLED: false, LIBRARY_FILTER_TYPES: actual.RESOURCE_TYPES };
});

vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, listResources: vi.fn(), deleteResource: vi.fn() };
});

const mockedResources = vi.mocked(resourcesLib);

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/library']}>
      <LibraryPage preferences={{} as never} />
    </MemoryRouter>
  );
}

describe('LibraryPage — load failure retry', () => {
  test('a load failure shows a "Try again" button; clicking it re-loads and clears the error on success', async () => {
    mockedResources.listResources.mockRejectedValueOnce(new ApiError('Could not load your library.', 500));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load your library.');
    expect(mockedResources.listResources).toHaveBeenCalledTimes(1);

    mockedResources.listResources.mockResolvedValueOnce([
      { id: 'r1', type: 'lesson_plan', title: 'Fractions', grade: '', subject: '', updatedAt: new Date().toISOString(), content: '', sourceQueryId: null } as never,
    ]);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Fractions')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mockedResources.listResources).toHaveBeenCalledTimes(2);
  });

  test('a second load failure after Retry shows the error again, without a duplicate request', async () => {
    mockedResources.listResources.mockRejectedValueOnce(new ApiError('Could not load your library.', 500));
    renderPage();
    await screen.findByRole('alert');

    mockedResources.listResources.mockRejectedValueOnce(new ApiError('The service is temporarily unavailable. Please try again in a moment.', 503));
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('The service is temporarily unavailable. Please try again in a moment.')).toBeInTheDocument();
    expect(mockedResources.listResources).toHaveBeenCalledTimes(2);
  });
});

// Teaching Slides, Slice 1: a `slides` row (or any type this build doesn't know, e.g. a stale cached PWA meeting a newer
// server) must render instead of throwing and blanking the whole Library, and must not add a Slides filter chip yet.
describe('LibraryPage — resource types', () => {
  const row = (id: string, type: string, title: string) =>
    ({ id, type, title, grade: '', subject: '', updatedAt: new Date().toISOString(), content: '', sourceQueryId: null }) as never;

  test('renders a slides deck and an unknown type alongside known ones', async () => {
    mockedResources.listResources.mockResolvedValueOnce([
      row('r1', 'lesson_plan', 'Fractions'),
      row('r2', 'slides', 'Photosynthesis deck'),
      row('r3', 'something_new', 'Future thing'),
    ]);
    renderPage();

    expect(await screen.findByText('Photosynthesis deck')).toBeInTheDocument();
    expect(screen.getByText('Future thing')).toBeInTheDocument();
    expect(screen.getByText('Fractions')).toBeInTheDocument();
    expect(screen.getByText('Slides')).toBeInTheDocument();
    // The unknown type falls back to the General Resource label.
    expect(screen.getAllByText('General Resource').length).toBeGreaterThan(0);
  });

  test('offers no Slides filter chip while VITE_SLIDES_ENABLED is off (the default)', async () => {
    mockedResources.listResources.mockResolvedValueOnce([]);
    renderPage();
    await screen.findByRole('button', { name: /lesson plan/i });
    expect(screen.queryByRole('button', { name: /^slides$/i })).not.toBeInTheDocument();
  });

  // Slice 3: a readable deck shows its first slide and slide count instead of a Markdown snippet.
  test('a deck card shows its first slide and slide count, not a text snippet', async () => {
    const deck = {
      version: 1, theme: 'classic_cream', aspect: '16:9',
      meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
      slides: [
        { id: 's_01', layout: 'title', title: 'First slide title' },
        { id: 's_02', layout: 'summary', title: 'Board', bullets: ['Light'] },
      ],
    };
    mockedResources.listResources.mockResolvedValueOnce([
      { ...(row('r2', 'slides', 'Photosynthesis deck') as object), content: '# Snippet text', structured: JSON.stringify(deck) } as never,
    ]);
    const { container } = renderPage();

    expect(await screen.findByText('Photosynthesis deck')).toBeInTheDocument();
    expect(container.querySelector('.library-card-thumb')?.textContent).toContain('First slide title');
    expect(screen.getByText(/2 slides/)).toBeInTheDocument();
    expect(screen.queryByText(/Snippet text/)).not.toBeInTheDocument();
  });

  // Review #6: typing in the search box re-renders the page on every keystroke; the decks are parsed once per loaded
  // list, so each thumbnail's text auto-fit isn't restarted by new slide objects.
  test('typing in the search box does not re-parse the decks', async () => {
    const deck = {
      version: 1, theme: 'classic_cream', aspect: '16:9',
      meta: { grade: '', subject: '', language: 'en', topic: 'T', source: 'topic' },
      slides: [{ id: 's_01', layout: 'title', title: 'Only slide' }],
    };
    mockedResources.listResources.mockResolvedValue([
      { ...(row('r1', 'slides', 'Deck one') as object), structured: JSON.stringify(deck) } as never,
    ]);
    const parse = vi.mocked(slidesLib.parseDeck);
    renderPage();
    await screen.findByText('Deck one');
    parse.mockClear();

    await userEvent.type(screen.getByLabelText('Search your library'), 'abc');

    expect(screen.getByLabelText('Search your library')).toHaveValue('abc'); // it re-rendered three times
    expect(parse).not.toHaveBeenCalled();
  });
});
