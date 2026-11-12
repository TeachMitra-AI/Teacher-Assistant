// Editing a saved deck, /slides/:id/edit: loads the teacher's deck, saves title + full deck with PATCH, shows the
// server's 404 and 400 as worded, never offers the editor for something that isn't a readable deck, and guards unsaved
// edits. The API layer is mocked; ownership and deck validation are proven server-side (resources.slides.test.js).
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import SlideEditorPage from './SlideEditorPage';
import { ApiError } from '../api';
import * as resourcesLib from '../lib/resources';
import type { LibraryResource } from '../types';

// Same test-only shim as ResourceWorkspace.test.tsx: a data router's Request rejects jsdom's AbortSignal.
const NativeRequest = globalThis.Request;
beforeAll(() => {
  globalThis.Request = class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal, ...rest } = init ?? {};
      super(input, rest);
      if (signal) Object.defineProperty(this, 'signal', { value: signal });
    }
  } as typeof Request;
});
afterAll(() => {
  globalThis.Request = NativeRequest;
});

const show = vi.fn();
vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show }) }));
vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, getResource: vi.fn(), updateResource: vi.fn() };
});
const resources = vi.mocked(resourcesLib);

const DECK = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Plants', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Plants' },
    { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    { id: 's_03', layout: 'explain', title: 'Outputs', bullets: ['Oxygen'] },
    { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Food'] },
  ],
};

function deckResource(overrides: Partial<LibraryResource> = {}): LibraryResource {
  return {
    id: 'd1', type: 'slides', title: 'Slides: Plants', grade: 'Class 7', subject: 'Science', language: 'en',
    content: '# Plants', structured: JSON.stringify(DECK), createdAt: '2026-11-12T00:00:00Z', updatedAt: '2026-11-12T00:00:00Z',
    ...overrides,
  } as LibraryResource;
}

function renderPage(id = 'd1') {
  const router = createMemoryRouter(
    [
      { path: '/slides/:id/edit', element: <SlideEditorPage preferences={{} as never} /> },
      { path: '/library/:id', element: <p>Deck view</p> },
      { path: '/library', element: <p>Library list</p> },
    ],
    { initialEntries: [`/slides/${id}/edit`] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

beforeEach(() => {
  vi.clearAllMocks();
  resources.getResource.mockResolvedValue(deckResource());
  resources.updateResource.mockImplementation(async (_id, input) => deckResource({ title: input.title }));
});

describe('SlideEditorPage', () => {
  test('loads the deck; Save sends only the title and the whole deck', async () => {
    renderPage();
    const title = await screen.findByLabelText('Deck title');
    expect(resources.getResource).toHaveBeenCalledWith('d1');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled(); // nothing changed yet

    await userEvent.clear(title);
    await userEvent.type(title, 'Plants, edited');
    await userEvent.clear(screen.getByLabelText('Slide title'));
    await userEvent.type(screen.getByLabelText('Slide title'), 'How plants make food');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(resources.updateResource).toHaveBeenCalledTimes(1));
    const [id, body] = resources.updateResource.mock.calls[0];
    expect(id).toBe('d1');
    expect(Object.keys(body).sort()).toEqual(['structured', 'title']);
    expect(body.title).toBe('Plants, edited');
    expect(JSON.parse(body.structured!).slides[0].title).toBe('How plants make food');
    expect(show).toHaveBeenCalledWith('Changes saved', 'success');
    // Saved: nothing is unsaved any more.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  test('a missing or not-yours deck (404) shows not-found and no editor', async () => {
    resources.getResource.mockRejectedValueOnce(new ApiError('Resource not found.', 404));
    renderPage();
    expect(await screen.findByText('This resource no longer exists.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Slide editor' })).not.toBeInTheDocument();
  });

  test('a resource that is not a readable deck gets no editor', async () => {
    resources.getResource.mockResolvedValueOnce(deckResource({ type: 'lesson_plan', structured: null } as never));
    renderPage();
    expect(await screen.findByText("This can't be edited as slides.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open it in the Library' })).toHaveAttribute('href', '/library/d1');
    expect(screen.queryByRole('group', { name: 'Slide editor' })).not.toBeInTheDocument();
  });

  test('an unreadable deck (newer version) gets no editor', async () => {
    resources.getResource.mockResolvedValueOnce(deckResource({ structured: '{"version":9}' }));
    renderPage();
    expect(await screen.findByText("This can't be edited as slides.")).toBeInTheDocument();
  });

  test("the server's 400 is shown as worded and the edits stay unsaved", async () => {
    resources.updateResource.mockRejectedValueOnce(new ApiError('structured did not match the expected slide deck format.', 400));
    renderPage();
    await userEvent.type(await screen.findByLabelText('Slide title'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(show).toHaveBeenCalledWith('structured did not match the expected slide deck format.', 'error'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('an invalid edit is caught before any request', async () => {
    renderPage();
    await userEvent.clear(await screen.findByLabelText('Slide title'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('Fix before saving: Slide 1: Add a title.')).toBeInTheDocument();
    expect(resources.updateResource).not.toHaveBeenCalled();
  });

  test('leaving with unsaved edits asks; declining stays, accepting leaves', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = renderPage();
    await userEvent.type(await screen.findByLabelText('Slide title'), '!');

    await act(async () => { await router.navigate('/library'); });
    expect(confirm).toHaveBeenCalledWith('You have unsaved changes. Leave without saving?');
    expect(router.state.location.pathname).toBe('/slides/d1/edit');

    confirm.mockReturnValue(true);
    await act(async () => { await router.navigate('/library'); });
    expect(screen.getByText('Library list')).toBeInTheDocument();
    confirm.mockRestore();
  });

  test('a clean editor leaves without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { router } = renderPage();
    await screen.findByLabelText('Deck title');
    await act(async () => { await router.navigate('/library'); });
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText('Library list')).toBeInTheDocument();
    confirm.mockRestore();
  });
});
