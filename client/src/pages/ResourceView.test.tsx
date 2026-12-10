// Teaching Slides, Slice 1: a saved deck opens in the existing viewer (its server-rendered Markdown), labelled Slides,
// without the Edit button: the Markdown workspace can't edit a deck, and the server rejects a text-only save of one.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ResourceView from './ResourceView';
import { ApiError } from '../api';
import * as resourcesLib from '../lib/resources';
import * as slidesLib from '../lib/slides';
import * as cacheLib from '../lib/slidesOfflineCache';

// Slice 5b: the signed-in teacher (switchable per test) and an in-memory stand-in for the IndexedDB deck cache, keyed
// like the real one (user id + resource id). The real module's IndexedDB paths are covered in slidesOfflineCache.test.ts.
const { auth, copies, teacher } = vi.hoisted(() => {
  // An assessment's letterhead reads the teacher's name, school and paper defaults.
  const teacher = { id: 'u1', name: 'Demo Teacher', school: { name: 'Test School' }, preferences: {} };
  return { teacher, auth: { user: teacher as { id: string } | null }, copies: new Map<string, unknown>() };
});
vi.mock('../auth', () => ({ useAuth: () => ({ user: auth.user }) }));
vi.mock('../lib/slidesOfflineCache', () => ({
  saveDeckCopy: vi.fn(async (userId: string, r: { id: string }) => { copies.set(`${userId}:${r.id}`, r); }),
  getDeckCopy: vi.fn(async (userId: string, id: string) => copies.get(`${userId}:${id}`) ?? null),
  removeDeckCopy: vi.fn(async (userId: string, id: string) => { copies.delete(`${userId}:${id}`); }),
  clearDeckCopies: vi.fn(async () => { copies.clear(); }),
}));

beforeEach(() => {
  auth.user = teacher;
  copies.clear();
  vi.mocked(cacheLib.saveDeckCopy).mockClear();
  vi.mocked(cacheLib.removeDeckCopy).mockClear();
});

vi.mock('../lib/slides', async (importOriginal) => {
  const actual = await importOriginal<typeof slidesLib>();
  // parseDeck wraps the real one so a test can count how often the page parses the deck.
  return { ...actual, duplicateDeck: vi.fn(), parseDeck: vi.fn(actual.parseDeck) };
});
// Duplicate is offered only with the client flag on; the flag-off case is ResourceView.slidesFlagOff.test.tsx.
vi.mock('../config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../config')>()), SLIDES_ENABLED: true }));

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, getResource: vi.fn(), deleteResource: vi.fn() };
});

const mockedResources = vi.mocked(resourcesLib);

function renderView(type: string) {
  mockedResources.getResource.mockResolvedValueOnce({
    id: 'r1', type, title: 'Photosynthesis', grade: 'Class 7', subject: 'Science', language: 'en',
    content: '# Photosynthesis\n\n## 1. Inputs\n\n- Sunlight', structured: null, sourceQueryId: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  } as never);
  return render(
    <MemoryRouter initialEntries={['/library/r1']}>
      <Routes>
        <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ResourceView — resource types', () => {
  test('a slide deck shows its content and type, with no Edit button', async () => {
    renderView('slides');
    // The server-rendered Markdown is shown as-is (it has its own '# Photosynthesis' heading too).
    expect(await screen.findByText('Sunlight')).toBeInTheDocument();
    expect(screen.getByText('Slides')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete/i })).toBeInTheDocument();
  });

  test('other resources keep their Edit button', async () => {
    renderView('lesson_plan');
    expect(await screen.findByRole('button', { name: /edit/i })).toBeInTheDocument();
  });

  // Slice 4b: a saved lesson plan offers "Make slides from this", which opens the generation page with it chosen.
  test('a lesson plan offers "Make slides from this", opening /slides/new with that plan', async () => {
    function SlidesNew() {
      return <p>Slides page {useLocation().search}</p>;
    }
    mockedResources.getResource.mockResolvedValueOnce({
      id: 'plan-1', type: 'lesson_plan', title: 'Plants plan', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '# Plants', structured: null, sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    render(
      <MemoryRouter initialEntries={['/library/plan-1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
          <Route path="/slides/new" element={<SlidesNew />} />
        </Routes>
      </MemoryRouter>
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Make slides from this' }));
    expect(await screen.findByText('Slides page ?from=plan-1')).toBeInTheDocument();
  });

  test.each(['activity', 'assessment', 'slides'])('a %s resource has no "Make slides from this"', async (type) => {
    renderView(type);
    expect(await screen.findByText('Sunlight')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /make slides/i })).not.toBeInTheDocument();
  });

  test('an unknown type renders with the General Resource label instead of crashing', async () => {
    renderView('something_new');
    expect(await screen.findByText('General Resource')).toBeInTheDocument();
  });
});

describe('ResourceView — quiz and worksheet letterhead', () => {
  test('a Hindi quiz shows the Hindi letterhead in place of the English preamble', async () => {
    mockedResources.getResource.mockResolvedValueOnce({
      id: 'r1', type: 'assessment', title: 'Quiz: Life (Class 1)', grade: 'Class 1', subject: 'Science', language: 'hi',
      content: '# Quiz: Life (Class 1)\n\n**Grade:** Class 1\n**Subject:** Science\n\n## Questions\n\n1. Q?\n\n## Answer Key\n\n1. A',
      structured: null, sourceQueryId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    const { container } = render(
      <MemoryRouter initialEntries={['/library/r1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(container.querySelector('.exam-header')).not.toBeNull());

    const paper = container.querySelector('.exam-paper');
    expect(paper).toHaveTextContent('Test School');
    expect(paper).toHaveTextContent('कक्षा: कक्षा 1');
    expect(paper).toHaveTextContent('विषय: विज्ञान');
    expect(paper).not.toHaveTextContent('Grade:');
    expect(paper).toHaveTextContent('Answer Key');
  });
});

// Slice 3: a deck this build can read opens in the deck viewer, with Duplicate; anything else keeps the Markdown view.
describe('ResourceView — slide decks', () => {
  const DECK = {
    version: 1,
    theme: 'dark_blue',
    aspect: '16:9',
    meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
    slides: [
      { id: 's_01', layout: 'title', title: 'Photosynthesis' },
      { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    ],
  };

  function renderDeck(structured: string | null) {
    mockedResources.getResource.mockResolvedValueOnce({
      id: 'r1', type: 'slides', title: 'Plants deck', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '# Photosynthesis\n\n## 1. Markdown fallback', structured, sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    return render(
      <MemoryRouter initialEntries={['/library/r1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
        </Routes>
      </MemoryRouter>
    );
  }

  test('opens the deck viewer instead of the Markdown', async () => {
    renderDeck(JSON.stringify(DECK));
    expect(await screen.findByRole('region', { name: 'Slide 1 of 2' })).toBeInTheDocument();
    expect(screen.queryByText('1. Markdown fallback')).not.toBeInTheDocument();
  });

  // Slice 4a (decision 2026-11-12): with the flag on, a readable deck's Edit opens the deck editor, never the Markdown
  // workspace (the server rejects a text-only save of a deck).
  test('Edit opens the deck editor', async () => {
    mockedResources.getResource.mockResolvedValueOnce({
      id: 'r1', type: 'slides', title: 'Plants deck', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '', structured: JSON.stringify(DECK), sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    render(
      <MemoryRouter initialEntries={['/library/r1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
          <Route path="/slides/:id/edit" element={<p>Deck editor</p>} />
          <Route path="/library/:id/edit" element={<p>Markdown workspace</p>} />
        </Routes>
      </MemoryRouter>
    );
    await userEvent.click(await screen.findByRole('button', { name: /^edit$/i }));
    expect(await screen.findByText('Deck editor')).toBeInTheDocument();
  });

  test('Duplicate saves a copy and opens it', async () => {
    vi.mocked(slidesLib.duplicateDeck).mockResolvedValueOnce({ id: 'r2' } as never);
    renderDeck(JSON.stringify(DECK));
    // The copy the page loads once it navigates to /library/r2.
    mockedResources.getResource.mockResolvedValueOnce({
      id: 'r2', type: 'slides', title: 'Copy of Plants deck', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '', structured: JSON.stringify(DECK), sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);

    await userEvent.click(await screen.findByRole('button', { name: /duplicate/i }));

    expect(slidesLib.duplicateDeck).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', type: 'slides' }));
    expect(await screen.findByRole('heading', { name: 'Copy of Plants deck' })).toBeInTheDocument();
    expect(mockedResources.getResource).toHaveBeenLastCalledWith('r2');
  });

  // Review #6: parseDeck builds a new object each call, which restarts every SlideView's text auto-fit, so the page
  // parses a loaded deck once, not on every render.
  test('the deck is parsed once per loaded resource, not on every page re-render', async () => {
    vi.mocked(slidesLib.duplicateDeck).mockReturnValueOnce(new Promise(() => {}));
    const parse = vi.mocked(slidesLib.parseDeck);
    parse.mockClear();
    renderDeck(JSON.stringify(DECK));

    await userEvent.click(await screen.findByRole('button', { name: /duplicate/i }));
    expect(screen.getByRole('button', { name: /duplicate/i })).toBeDisabled(); // the page re-rendered

    expect(parse).toHaveBeenCalledTimes(1);
  });

  test('a page re-render (here, Duplicate in progress) keeps the slide the teacher is on', async () => {
    vi.mocked(slidesLib.duplicateDeck).mockReturnValueOnce(new Promise(() => {}));
    renderDeck(JSON.stringify(DECK));
    await userEvent.click(await screen.findByRole('button', { name: 'Next slide' }));
    await userEvent.click(screen.getByRole('button', { name: /duplicate/i }));
    expect(screen.getByRole('button', { name: /duplicate/i })).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Slide 2 of 2' })).toBeInTheDocument();
  });

  test('a deck this build cannot read falls back to its Markdown, with no Duplicate or Edit', async () => {
    renderDeck('{"version":9}');
    expect(await screen.findByText('1. Markdown fallback')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /duplicate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^present$/i })).not.toBeInTheDocument();
  });

  // Slice 5a: Present opens the presenter over the page; leaving it puts focus back on Present.
  test('Present opens Present mode, and Escape returns to the page with focus on Present', async () => {
    renderDeck(JSON.stringify(DECK));
    const present = await screen.findByRole('button', { name: /^present$/i });
    await userEvent.click(present);
    const presenter = await screen.findByRole('dialog', { name: 'Presenting: Plants deck' });
    expect(within(presenter).getByRole('region', { name: 'Slide 1 of 2' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /^Presenting/ })).not.toBeInTheDocument();
    expect(present).toHaveFocus();
  });
});

// Slice 5b: an offline copy of each readable deck (user-scoped), shown only when the network fails; Save as PDF.
describe('ResourceView — offline copy and Save as PDF', () => {
  const DECK = {
    version: 1,
    theme: 'dark_blue',
    aspect: '16:9',
    meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
    slides: [
      { id: 's_01', layout: 'title', title: 'Photosynthesis' },
      { id: 's_02', layout: 'explain', title: 'Inputs <img src=x onerror=alert(1)>', bullets: ['Sunlight'] },
      {
        id: 's_03', layout: 'question', title: 'Check',
        question: { type: 'short_answer', prompt: 'What do leaves need?', answer: 'Sunlight and water' },
      },
    ],
  };
  const resource = (over: Record<string, unknown> = {}) => ({
    id: 'r1', type: 'slides', title: 'Plants deck', grade: 'Class 7', subject: 'Science', language: 'en',
    content: '# Photosynthesis\n\n## 1. Markdown fallback', structured: JSON.stringify(DECK), sourceQueryId: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...over,
  });

  function renderAt(id = 'r1') {
    return render(
      <MemoryRouter initialEntries={[`/library/${id}`]}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
          <Route path="/library" element={<p>Library page</p>} />
        </Routes>
      </MemoryRouter>
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.classList.remove('slides-printing');
  });

  test('a readable deck is saved for this teacher when it loads', async () => {
    mockedResources.getResource.mockResolvedValueOnce(resource() as never);
    renderAt();
    await screen.findByRole('region', { name: 'Slide 1 of 3' });
    await waitFor(() => expect(cacheLib.saveDeckCopy).toHaveBeenCalledWith('u1', expect.objectContaining({ id: 'r1' })));
    expect(screen.queryByText(/you’re offline/i)).not.toBeInTheDocument();
  });

  test('an unreadable deck and other resource types are not saved', async () => {
    mockedResources.getResource.mockResolvedValueOnce(resource({ structured: '{"version":9}' }) as never);
    const { unmount } = renderAt();
    await screen.findByText('1. Markdown fallback');
    unmount();
    mockedResources.getResource.mockResolvedValueOnce(resource({ type: 'lesson_plan', structured: null }) as never);
    renderAt();
    await screen.findByText('1. Markdown fallback');
    expect(cacheLib.saveDeckCopy).not.toHaveBeenCalled();
  });

  test('with no network, the saved copy opens with an offline note, and Present works', async () => {
    copies.set('u1:r1', resource());
    mockedResources.getResource.mockRejectedValueOnce(new ApiError('Network error', 0));
    renderAt();
    expect(await screen.findByRole('region', { name: 'Slide 1 of 3' })).toBeInTheDocument();
    expect(screen.getByText('You’re offline. Showing the copy saved on this device.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^present$/i }));
    expect(await screen.findByRole('dialog', { name: 'Presenting: Plants deck' })).toBeInTheDocument();
    // The offline copy isn't written back over itself.
    expect(cacheLib.saveDeckCopy).not.toHaveBeenCalled();
  });

  test('with no network and no copy, the usual error shows', async () => {
    mockedResources.getResource.mockRejectedValueOnce(new ApiError('Network error', 0));
    renderAt();
    expect(await screen.findByText('Could not load this resource.')).toBeInTheDocument();
  });

  test("another teacher's copy on the same browser is never shown", async () => {
    copies.set('u1:r1', resource());
    auth.user = { id: 'u2' };
    mockedResources.getResource.mockRejectedValueOnce(new ApiError('Network error', 0));
    renderAt();
    expect(await screen.findByText('Could not load this resource.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Slide/ })).not.toBeInTheDocument();
  });

  test('a 404 removes the copy and never falls back to it', async () => {
    copies.set('u1:r1', resource());
    mockedResources.getResource.mockRejectedValueOnce(new ApiError('Not found', 404));
    renderAt();
    expect(await screen.findByText('This resource no longer exists.')).toBeInTheDocument();
    expect(cacheLib.removeDeckCopy).toHaveBeenCalledWith('u1', 'r1');
    expect(copies.has('u1:r1')).toBe(false);
    expect(screen.queryByRole('region', { name: /^Slide/ })).not.toBeInTheDocument();
  });

  test.each([401, 403, 500])('a %i answer from the server never opens the copy', async (status) => {
    copies.set('u1:r1', resource());
    mockedResources.getResource.mockRejectedValueOnce(new ApiError('No', status));
    renderAt();
    expect(await screen.findByText('Could not load this resource.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Slide/ })).not.toBeInTheDocument();
  });

  test('deleting a deck removes its copy', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedResources.getResource.mockResolvedValueOnce(resource() as never);
    mockedResources.deleteResource.mockResolvedValueOnce(undefined);
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: /delete this resource/i }));
    expect(await screen.findByText('Library page')).toBeInTheDocument();
    expect(cacheLib.removeDeckCopy).toHaveBeenCalledWith('u1', 'r1');
  });

  test('Save as PDF prints one page per slide, answers shown, text escaped, with the WhatsApp hint', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(document.body).toHaveClass('slides-printing');
    });
    mockedResources.getResource.mockResolvedValueOnce(resource() as never);
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: /save as pdf/i }));

    expect(screen.getByText('Choose “Save as PDF” in the print dialog, then share the file in WhatsApp.')).toBeInTheDocument();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const sheet = screen.getByTestId('slides-print');
    expect(sheet.querySelectorAll('.slides-print-page')).toHaveLength(3);
    expect(within(sheet).getByText('Sunlight and water')).toBeInTheDocument();
    // Model text stays text: the injected tag is escaped, never an element.
    expect(sheet.querySelector('img')).toBeNull();
    expect(sheet.textContent).toContain('<img src=x onerror=alert(1)>');

    window.dispatchEvent(new Event('afterprint'));
    expect(document.body).not.toHaveClass('slides-printing');

    // A second press prints again.
    await userEvent.click(screen.getByRole('button', { name: /save as pdf/i }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
  });

  // Review #3: the page stays mounted across /library/:id; another resource mustn't inherit the print sheet or hint.
  test('moving to another deck (Duplicate) drops the print sheet and the hint', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    mockedResources.getResource.mockResolvedValueOnce(resource() as never);
    vi.mocked(slidesLib.duplicateDeck).mockResolvedValueOnce({ id: 'r2' } as never);
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: /save as pdf/i }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('slides-print')).toBeInTheDocument();

    mockedResources.getResource.mockResolvedValueOnce(resource({ id: 'r2', title: 'Copy of Plants deck' }) as never);
    await userEvent.click(screen.getByRole('button', { name: /duplicate/i }));

    expect(await screen.findByRole('heading', { name: 'Copy of Plants deck' })).toBeInTheDocument();
    expect(screen.queryByTestId('slides-print')).not.toBeInTheDocument();
    expect(screen.queryByText(/then share the file in WhatsApp/)).not.toBeInTheDocument();
    expect(print).toHaveBeenCalledTimes(1);
  });
});
