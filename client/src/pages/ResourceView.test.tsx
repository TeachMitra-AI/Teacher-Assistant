// Teaching Slides, Slice 1: a saved deck opens in the existing viewer (its server-rendered Markdown), labelled Slides,
// without the Edit button: the Markdown workspace can't edit a deck, and the server rejects a text-only save of one.
import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ResourceView from './ResourceView';
import * as resourcesLib from '../lib/resources';
import * as slidesLib from '../lib/slides';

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
