// Teaching Slides generation page: each source sends the right request, Cancel aborts it, errors are shown, the deck
// opens in the editor, and Save stores the edited deck and opens it. The API layer is mocked; the server's own
// validation is covered by server tests.
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import SlidesGeneratorPage from './SlidesGeneratorPage';
import { ApiError } from '../api';
import * as slidesLib from '../lib/slides';
import * as resourcesLib from '../lib/resources';

// A data router builds a fetch `Request` for every real navigation; under jsdom its AbortSignal is rejected by Node's
// Request. Same test-only shim as ResourceWorkspace.test.tsx: keep the signal the router passed in.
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
vi.mock('../auth', () => ({
  useAuth: () => ({
    user: { id: 'u1', role: 'teacher', preferences: { defaultGrade: 'Class 7', defaultSubject: 'Science', defaultLanguage: 'hi' } },
  }),
}));
// The pages source is offered only with the client attachments flag on (D17).
vi.mock('../config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../config')>()), ATTACHMENTS_ENABLED: true }));
vi.mock('../lib/imageDownscale', () => ({ downscaleImage: vi.fn(async (f: File) => f) }));
vi.mock('../lib/slides', async (importOriginal) => {
  const actual = await importOriginal<typeof slidesLib>();
  return {
    ...actual,
    generateSlides: vi.fn(),
    generateSlidesFromPlan: vi.fn(),
    generateSlidesFromPages: vi.fn(),
    saveDeck: vi.fn(),
  };
});
vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, listResources: vi.fn() };
});

const slides = vi.mocked(slidesLib);
const resources = vi.mocked(resourcesLib);

// A valid deck: the editor checks the server's deck rules (at least 4 slides) before Save.
const DECK = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'hi', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis' },
    { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    { id: 's_03', layout: 'explain', title: 'Outputs', bullets: ['Oxygen'] },
    { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Leaves make food'] },
  ],
};
const RESULT = { structured: JSON.stringify(DECK), content: '# Photosynthesis', requestId: 'r1' };

// A data router (not MemoryRouter): the page uses useBlocker for its unsaved-changes guard, which needs one.
function renderPage(path = '/slides/new') {
  const router = createMemoryRouter(
    [
      { path: '/slides/new', element: <SlidesGeneratorPage preferences={{} as never} /> },
      { path: '/library/:id', element: <p>Opened saved deck</p> },
      { path: '/library', element: <p>Library list</p> },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

async function generateTopicDeck() {
  await userEvent.type(screen.getByLabelText('Topic (required)'), 'Photosynthesis');
  await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
  return screen.findByLabelText('Deck title');
}

beforeEach(() => {
  vi.clearAllMocks();
  slides.generateSlides.mockResolvedValue(RESULT);
  slides.generateSlidesFromPlan.mockResolvedValue(RESULT);
  slides.generateSlidesFromPages.mockResolvedValue(RESULT);
  resources.listResources.mockResolvedValue([
    { id: 'plan-1', type: 'lesson_plan', title: 'Plants plan' },
    { id: 'plan-2', type: 'lesson_plan', title: 'Water plan' },
  ] as never);
});

describe('SlidesGeneratorPage — topic', () => {
  test('prefills class, subject and language from the profile and sends a topic request', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), 'Photosynthesis');
    await userEvent.click(screen.getByLabelText('Diagrams'));
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));

    await waitFor(() => expect(slides.generateSlides).toHaveBeenCalledTimes(1));
    const [input, signal] = slides.generateSlides.mock.calls[0];
    expect(input).toEqual({
      topic: 'Photosynthesis', grade: 'Class 7', subject: 'Science', language: 'hi', length: 10,
      include: { ...slidesLib.DEFAULT_SLIDE_INCLUDE, diagrams: false }, instructions: undefined,
    });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(await screen.findByRole('region', { name: 'Slide 1 of 4' })).toBeInTheDocument();
    expect(screen.getByLabelText('Deck title')).toHaveValue('Slides: Photosynthesis (Class 7)');
  });

  test('a missing topic is caught before any request (the browser\'s required-field check)', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(screen.getByLabelText('Topic (required)')).toBeInvalid();
    expect(slides.generateSlides).not.toHaveBeenCalled();
  });

  test('a whitespace-only topic passes the browser check but is still caught', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), '   ');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(show).toHaveBeenCalledWith('Please enter a topic', 'error');
    expect(slides.generateSlides).not.toHaveBeenCalled();
  });

  test('a server error is shown as the server worded it', async () => {
    slides.generateSlides.mockRejectedValueOnce(new ApiError("You have used up today's slide deck budget.", 429, { code: 'BUDGET_EXHAUSTED' }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), 'Plants');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent("You have used up today's slide deck budget.");
  });

  test('Cancel aborts the request and shows no error', async () => {
    slides.generateSlides.mockImplementationOnce((_input, signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), 'Plants');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    await userEvent.click(await screen.findByRole('button', { name: /cancel/i }));

    expect(slides.generateSlides.mock.calls[0][1]?.aborted).toBe(true);
    await waitFor(() => expect(show).toHaveBeenCalledWith('Generation cancelled', 'info'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /make slides/i })).toBeEnabled();
  });

  test('a deck this build cannot read is reported instead of crashing', async () => {
    slides.generateSlides.mockResolvedValueOnce({ ...RESULT, structured: '{"version":9}' });
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), 'Plants');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The slides could not be shown');
  });

  test('Save stores the deck with its title and opens it in the Library', async () => {
    slides.saveDeck.mockResolvedValueOnce({ id: 'saved-1' } as never);
    renderPage();
    await userEvent.type(screen.getByLabelText('Topic (required)'), 'Photosynthesis');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    const titleInput = await screen.findByLabelText('Deck title');
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Plants for Class 7');
    await userEvent.click(screen.getByRole('button', { name: /save to library/i }));

    expect(slides.saveDeck).toHaveBeenCalledWith('Plants for Class 7', RESULT.structured);
    expect(await screen.findByText('Opened saved deck')).toBeInTheDocument();
  });
});

describe('SlidesGeneratorPage — editing before Save', () => {
  test('Save sends the edited deck, trimmed, and the guard lets it open the saved deck', async () => {
    slides.saveDeck.mockResolvedValueOnce({ id: 'saved-1' } as never);
    const confirm = vi.spyOn(window, 'confirm');
    renderPage();
    await generateTopicDeck();
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Inputs' }));
    const point = screen.getByLabelText('Point 1');
    await userEvent.clear(point);
    await userEvent.type(point, '  Sunlight and water ');
    await userEvent.click(screen.getByRole('button', { name: /save to library/i }));

    const sent = JSON.parse(slides.saveDeck.mock.calls[0][1]);
    expect(sent.slides[1].bullets).toEqual(['Sunlight and water']);
    expect({ ...sent, slides: sent.slides.filter((_: unknown, i: number) => i !== 1) })
      .toEqual({ ...DECK, slides: DECK.slides.filter((_, i) => i !== 1) });
    expect(await screen.findByText('Opened saved deck')).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  test('Save is disabled and says why while a slide breaks a rule', async () => {
    renderPage();
    await generateTopicDeck();
    await userEvent.clear(screen.getByLabelText('Slide title'));
    expect(screen.getByRole('button', { name: /save to library/i })).toBeDisabled();
    expect(screen.getByText('Fix before saving: Slide 1: Add a title.')).toBeInTheDocument();
    expect(slides.saveDeck).not.toHaveBeenCalled();
  });

  test('Regenerate over edits asks first; declining keeps the edits and sends nothing', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage();
    await generateTopicDeck();
    await userEvent.type(screen.getByLabelText('Slide title'), '!');
    await userEvent.click(screen.getAllByRole('button', { name: /regenerate/i })[0]);
    expect(confirm).toHaveBeenCalledWith('Regenerating will replace your edited slides. Continue?');
    expect(slides.generateSlides).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Slide title')).toHaveValue('Photosynthesis!');
    confirm.mockRestore();
  });

  test('Regenerate without edits does not ask', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderPage();
    await generateTopicDeck();
    await userEvent.click(screen.getAllByRole('button', { name: /regenerate/i })[0]);
    await waitFor(() => expect(slides.generateSlides).toHaveBeenCalledTimes(2));
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  // Review finding #1: the editor used to unmount while generating, so a cancelled or failed Regenerate brought back
  // the old generated deck and silently dropped the teacher's edits.
  test('a confirmed Regenerate that is then cancelled keeps every edit (and the undo history)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { router } = renderPage();
    await generateTopicDeck();
    await userEvent.type(screen.getByLabelText('Slide title'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 2: Inputs' }));
    await userEvent.type(screen.getByLabelText('Point 1'), ' and water');

    slides.generateSlides.mockImplementationOnce((_input, signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    await userEvent.click(screen.getAllByRole('button', { name: /regenerate/i })[0]);
    expect(confirm).toHaveBeenCalledWith('Regenerating will replace your edited slides. Continue?');
    expect(screen.queryByRole('region', { name: 'Generated slides' })).not.toBeInTheDocument(); // hidden while generating
    await userEvent.click(await screen.findByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(show).toHaveBeenCalledWith('Generation cancelled', 'info'));

    expect(screen.getByRole('region', { name: 'Generated slides' })).toBeInTheDocument();
    expect(screen.getByLabelText('Point 1')).toHaveValue('Sunlight and water');
    await userEvent.click(screen.getByRole('button', { name: 'Edit slide 1: Photosynthesis!' }));
    expect(screen.getByLabelText('Slide title')).toHaveValue('Photosynthesis!');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    // Still unsaved, so leaving still asks.
    confirm.mockReset().mockReturnValue(false);
    await act(() => router.navigate('/library'));
    expect(confirm).toHaveBeenCalledWith('Your edited slides are not saved. Leave without saving?');
    confirm.mockRestore();
  });

  test('a confirmed Regenerate that fails keeps the edits too', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();
    await generateTopicDeck();
    await userEvent.type(screen.getByLabelText('Slide title'), '!');
    slides.generateSlides.mockRejectedValueOnce(new ApiError('The slides took too long. Please try again.', 504, {}));
    await userEvent.click(screen.getAllByRole('button', { name: /regenerate/i })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('The slides took too long.');
    expect(screen.getByLabelText('Slide title')).toHaveValue('Photosynthesis!');
    confirm.mockRestore();
  });

  // Review finding #3: a title-only change is unsaved work too.
  test('changing only the deck title counts as unsaved: leaving asks', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = renderPage();
    const titleInput = await generateTopicDeck();
    await userEvent.type(titleInput, ' (revised)');
    await act(() => router.navigate('/library'));
    expect(confirm).toHaveBeenCalledWith('Your edited slides are not saved. Leave without saving?');
    expect(screen.getByLabelText('Deck title')).toHaveValue('Slides: Photosynthesis (Class 7) (revised)');
    confirm.mockRestore();
  });

  test('leaving with unsaved edits asks; declining stays on the page', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = renderPage();
    await generateTopicDeck();
    await userEvent.type(screen.getByLabelText('Slide title'), '!');
    await act(() => router.navigate('/library'));
    expect(confirm).toHaveBeenCalledWith('Your edited slides are not saved. Leave without saving?');
    expect(screen.getByLabelText('Deck title')).toBeInTheDocument();
    confirm.mockRestore();
  });
});

describe('SlidesGeneratorPage — lesson plan', () => {
  test('?from= preselects that plan and sends only its id', async () => {
    renderPage('/slides/new?from=plan-2');
    expect(screen.getByRole('radio', { name: /lesson plan/i })).toHaveAttribute('aria-checked', 'true');
    const select = await screen.findByLabelText('Lesson plan (required)');
    expect(select).toHaveValue('plan-2');
    // The server's cap (100), not its default of 50, so older plans are reachable.
    expect(resources.listResources).toHaveBeenCalledWith({ type: 'lesson_plan', limit: 100 });

    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    await waitFor(() => expect(slides.generateSlidesFromPlan).toHaveBeenCalledTimes(1));
    expect(slides.generateSlidesFromPlan.mock.calls[0][0]).toMatchObject({ resourceId: 'plan-2', length: 10 });
    expect(slides.generateSlidesFromPlan.mock.calls[0][0]).not.toHaveProperty('topic');
    expect(slides.generateSlides).not.toHaveBeenCalled();
  });

  test("a plan deck uses the plan's class and subject: the profile defaults are not sent", async () => {
    renderPage('/slides/new?from=plan-1');
    await screen.findByLabelText('Lesson plan (required)');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    await waitFor(() => expect(slides.generateSlidesFromPlan).toHaveBeenCalledTimes(1));
    const input = slides.generateSlidesFromPlan.mock.calls[0][0];
    expect(input.grade).toBeUndefined();
    expect(input.subject).toBeUndefined();
  });

  test('switching to a lesson plan clears class and subject; switching back restores the profile defaults', async () => {
    renderPage();
    const classSelect = () => screen.getByRole('combobox', { name: 'Class' });
    expect(classSelect()).toHaveValue('Class 7');
    await userEvent.click(screen.getByRole('radio', { name: /lesson plan/i }));
    expect(classSelect()).toHaveValue('');
    await userEvent.click(screen.getByRole('radio', { name: /^topic/i }));
    expect(classSelect()).toHaveValue('Class 7');
    expect(screen.getByRole('combobox', { name: 'Subject' })).toHaveValue('Science');
  });

  test('without a chosen plan, nothing is sent', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /lesson plan/i }));
    await screen.findByLabelText('Lesson plan (required)');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(show).toHaveBeenCalledWith('Choose a lesson plan', 'error');
    expect(slides.generateSlidesFromPlan).not.toHaveBeenCalled();
  });

  test('a full list says it shows only the most recent plans', async () => {
    resources.listResources.mockResolvedValueOnce(
      Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, type: 'lesson_plan', title: `Plan ${i}` })) as never,
    );
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /lesson plan/i }));
    expect(await screen.findByText('Showing your 100 most recently updated plans.')).toBeInTheDocument();
  });

  test('a shorter list shows no such note', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /lesson plan/i }));
    await screen.findByLabelText('Lesson plan (required)');
    expect(screen.queryByText(/most recently updated plans/)).not.toBeInTheDocument();
  });

  test('a teacher with no saved plans is told so', async () => {
    resources.listResources.mockResolvedValueOnce([]);
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /lesson plan/i }));
    expect(await screen.findByText(/no saved lesson plans yet/i)).toBeInTheDocument();
  });
});

describe('SlidesGeneratorPage — textbook pages', () => {
  test('sends the picked pages with the chapter name', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /textbook pages/i }));
    const page = new File(['img'], 'page1.jpg', { type: 'image/jpeg' });
    await userEvent.upload(screen.getByTestId('slides-file-input'), page);
    expect(await screen.findByText('page1.jpg')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Chapter / topic name (required)'), 'Chapter 1');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));

    await waitFor(() => expect(slides.generateSlidesFromPages).toHaveBeenCalledTimes(1));
    const [input, files] = slides.generateSlidesFromPages.mock.calls[0];
    expect(input).toMatchObject({ topic: 'Chapter 1', length: 10 });
    expect(files).toEqual([page]);
  });

  test('no pages: nothing is sent', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: /textbook pages/i }));
    await userEvent.type(screen.getByLabelText('Chapter / topic name (required)'), 'Chapter 1');
    await userEvent.click(screen.getByRole('button', { name: /make slides/i }));
    expect(show).toHaveBeenCalledWith('Add at least one textbook page', 'error');
    expect(slides.generateSlidesFromPages).not.toHaveBeenCalled();
  });
});
