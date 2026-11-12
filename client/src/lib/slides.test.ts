// Teaching Slides client lib: the defensive deck reader and the request shapes sent to the slides routes.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import * as apiModule from '../api';
import {
  parseDeck, generateSlides, generateSlidesFromPlan, generateSlidesFromPages, saveDeck, duplicateDeck, defaultDeckTitle,
  assistSlide, DEFAULT_SLIDE_INCLUDE, type SlideDeck,
} from './slides';
import { listResources, MAX_LIST_LIMIT } from './resources';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof apiModule>();
  return { ...actual, api: vi.fn() };
});
const api = vi.mocked(apiModule.api);

const deck = (overrides: Record<string, unknown> = {}) => ({
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis' },
    { id: 's_02', layout: 'question', title: 'Check', question: { type: 'true_false', prompt: 'Plants need light.', answer: 'True' } },
  ],
  ...overrides,
});

beforeEach(() => {
  api.mockReset();
  api.mockResolvedValue({ structured: '{}', content: '', requestId: 'r' } as never);
});

describe('parseDeck', () => {
  test('reads a valid deck', () => {
    expect(parseDeck(JSON.stringify(deck()))?.slides).toHaveLength(2);
  });

  test.each([
    ['null', null],
    ['an empty string', ''],
    ['bad JSON', '{not json'],
    ['another version', JSON.stringify(deck({ version: 2 }))],
    ['an unknown theme', JSON.stringify(deck({ theme: 'neon' }))],
    ['no slides', JSON.stringify(deck({ slides: [] }))],
    ['an unknown layout', JSON.stringify(deck({ slides: [{ id: 's_01', layout: 'video', title: 'x' }] }))],
    ['a slide without a title', JSON.stringify(deck({ slides: [{ id: 's_01', layout: 'title' }] }))],
    ['non-string bullets', JSON.stringify(deck({ slides: [{ id: 's_01', layout: 'explain', title: 'x', bullets: [1, 2] }] }))],
    ['a question without an answer', JSON.stringify(deck({ slides: [{ id: 's_01', layout: 'question', title: 'x', question: { prompt: 'p' } }] }))],
  ])('returns null for %s, so the page falls back to Markdown', (_label, input) => {
    expect(parseDeck(input as string | null)).toBeNull();
  });
});

describe('generation requests', () => {
  const common = { grade: 'Class 7', language: 'hi', length: 6 as const, include: DEFAULT_SLIDE_INCLUDE };

  test('topic: POST /resources/generate-slides with the abort signal', async () => {
    const controller = new AbortController();
    await generateSlides({ ...common, topic: 'Plants' }, controller.signal);
    expect(api).toHaveBeenCalledWith('/resources/generate-slides', {
      method: 'POST', body: { ...common, topic: 'Plants' }, signal: controller.signal,
    });
  });

  test('lesson plan: the same route with source lesson_plan and the resource id, never the plan text', async () => {
    await generateSlidesFromPlan({ ...common, resourceId: 'plan-1' });
    const [path, opts] = api.mock.calls[0];
    expect(path).toBe('/resources/generate-slides');
    expect(opts?.body).toEqual({ ...common, resourceId: 'plan-1', source: 'lesson_plan' });
  });

  test('pages: multipart with every file under `files` and the request as JSON under `params`', async () => {
    const a = new File(['a'], 'p1.jpg', { type: 'image/jpeg' });
    const b = new File(['b'], 'p2.pdf', { type: 'application/pdf' });
    await generateSlidesFromPages({ ...common, topic: 'Chapter 1' }, [a, b]);
    const [path, opts] = api.mock.calls[0];
    expect(path).toBe('/resources/generate-slides-from-source');
    const form = opts?.body as FormData;
    expect(form.getAll('files')).toHaveLength(2);
    expect(JSON.parse(form.get('params') as string)).toEqual({ ...common, topic: 'Chapter 1' });
  });
});

// The assist reply is model output (re-shaped by the server); only a slide that keeps the asked-for id and layout and
// still reads as a deck may reach the editor.
describe('assistSlide', () => {
  const d = deck() as unknown as SlideDeck;
  const good = { id: 's_02', layout: 'question', title: 'Quick check', question: { type: 'true_false', prompt: 'Light is needed.', answer: 'True' } };

  test('POSTs the deck as an object with the slide id and action, with the abort signal, and returns the slide', async () => {
    api.mockResolvedValueOnce({ slide: good, requestId: 'r' } as never);
    const controller = new AbortController();
    await expect(assistSlide(d, 's_02', 'simplify', controller.signal)).resolves.toEqual(good);
    expect(api).toHaveBeenCalledWith('/resources/slides/assist', {
      method: 'POST',
      body: { deck: d, slideId: 's_02', action: 'simplify' },
      signal: controller.signal,
    });
    expect(typeof (api.mock.calls[0][1] as { body: { deck: unknown } }).body.deck).toBe('object');
  });

  test.each([
    ['no slide', {}],
    ['a slide that is not an object', { slide: 'text' }],
    ['another slide id', { slide: { ...good, id: 's_01' } }],
    ['another layout', { slide: { ...good, layout: 'explain' } }],
    ['a slide the deck reader rejects', { slide: { ...good, title: 42 } }],
  ])('rejects a reply with %s, so nothing can be applied', async (_label, reply) => {
    api.mockResolvedValueOnce(reply as never);
    await expect(assistSlide(d, 's_02', 'regenerate')).rejects.toMatchObject({ code: 'INVALID_AI_RESPONSE' });
  });

  test('a server error is passed through as worded', async () => {
    api.mockRejectedValueOnce(new apiModule.ApiError("You have used up today's slide deck budget.", 429, { code: 'BUDGET_EXHAUSTED' }));
    await expect(assistSlide(d, 's_02', 'simplify')).rejects.toThrow("You have used up today's slide deck budget.");
  });
});

describe('listResources limit (the lesson-plan picker)', () => {
  test('sends limit in the query only when given', async () => {
    api.mockResolvedValue({ resources: [] } as never);
    await listResources({ type: 'lesson_plan', limit: MAX_LIST_LIMIT });
    await listResources({ type: 'lesson_plan' });
    expect(api.mock.calls[0][0]).toBe('/resources?type=lesson_plan&limit=100');
    expect(api.mock.calls[1][0]).toBe('/resources?type=lesson_plan');
  });
});

describe('saving', () => {
  test('saveDeck sends only the type, a trimmed title and the deck (the server derives the rest)', async () => {
    api.mockResolvedValue({ resource: { id: 'new' } } as never);
    await saveDeck('  My deck  ', '{"version":1}');
    expect(api).toHaveBeenCalledWith('/resources', {
      method: 'POST', body: { type: 'slides', title: 'My deck', structured: '{"version":1}' },
    });
  });

  test('duplicateDeck saves a "Copy of" with the same deck, within the 200-character title limit', async () => {
    api.mockResolvedValue({ resource: { id: 'copy' } } as never);
    await duplicateDeck({ id: 'r1', title: 'x'.repeat(199), structured: '{"d":1}' } as never);
    const body = api.mock.calls[0][1]?.body as { title: string; structured: string };
    expect(body.title.startsWith('Copy of ')).toBe(true);
    expect(body.title).toHaveLength(200);
    expect(body.structured).toBe('{"d":1}');
  });

  test('defaultDeckTitle', () => {
    expect(defaultDeckTitle('Photosynthesis', 'Class 7')).toBe('Slides: Photosynthesis (Class 7)');
    expect(defaultDeckTitle('', '')).toBe('Slides: Untitled');
  });

  test('defaultDeckTitle does not repeat a lesson plan\'s label or class (found in browser testing)', () => {
    // The plan title becomes the topic; before the fix this gave "Slides: Lesson Plan: Photosynthesis (Class 6-8) (Class 6-8)".
    expect(defaultDeckTitle('Lesson Plan: Photosynthesis (Class 6-8)', 'Class 6-8')).toBe('Slides: Photosynthesis (Class 6-8)');
    expect(defaultDeckTitle('lesson plan - Fractions', 'Class 5')).toBe('Slides: Fractions (Class 5)');
    expect(defaultDeckTitle('Lesson Plan:', '')).toBe('Slides: Untitled');
  });
});
