// Teaching Slides generation page: each source sends the right request, Cancel aborts it, errors are shown, and Save
// stores the deck and opens it. The API layer is mocked; the server's own validation is covered by server tests.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SlidesGeneratorPage from './SlidesGeneratorPage';
import { ApiError } from '../api';
import * as slidesLib from '../lib/slides';
import * as resourcesLib from '../lib/resources';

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

const DECK = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'hi', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis' },
    { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
  ],
};
const RESULT = { structured: JSON.stringify(DECK), content: '# Photosynthesis', requestId: 'r1' };

function renderPage(path = '/slides/new') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/slides/new" element={<SlidesGeneratorPage preferences={{} as never} />} />
        <Route path="/library/:id" element={<p>Opened saved deck</p>} />
      </Routes>
    </MemoryRouter>
  );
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
    expect(await screen.findByRole('region', { name: 'Slide 1 of 2' })).toBeInTheDocument();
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
