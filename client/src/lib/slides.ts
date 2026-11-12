// Teaching Slides client (docs/features/teaching-slides/README.md): deck types, the request vocabularies, and thin API
// wrappers. The server is the authority for everything here: it validates every request (generateSlides.js), every
// generated deck and every saved deck (slideDeckSchema.js). parseDeck() is only a defensive reader so a malformed or
// newer deck falls back to the Markdown view instead of crashing a page.
import { api, ApiError } from '../api';
import { createResource } from './resources';
import type { LearningRepresentationData, LearningRepresentationType, LibraryResource } from '../types';

// ---- Vocabularies mirrored from server/src/actions/schemas/generateSlides.js and lib/slideDeckSchema.js. Pinned by
// server/test/slidesClientDrift.test.js; change both in the same commit.
export const SLIDE_LENGTHS = [6, 10] as const;
export const SLIDE_INCLUDE_KEYS = ['examples', 'diagrams', 'questions', 'activity', 'blackboardSummary', 'speakerNotes'] as const;
export const SLIDE_LAYOUTS = [
  'title', 'objectives', 'explain', 'explain_diagram', 'worked_example', 'question', 'activity', 'summary',
] as const;
export const SLIDE_THEMES = ['classic_cream', 'dark_blue', 'high_contrast'] as const;
// ---- end of mirrored values

export type SlideLength = (typeof SLIDE_LENGTHS)[number];
export type SlideIncludeKey = (typeof SLIDE_INCLUDE_KEYS)[number];
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number];
export type SlideTheme = (typeof SLIDE_THEMES)[number];
export type SlideInclude = Record<SlideIncludeKey, boolean>;

export const SLIDE_LENGTH_LABELS: Record<SlideLength, string> = { 6: 'Short (6 slides)', 10: 'Standard (10 slides)' };

export const SLIDE_INCLUDE_LABELS: Record<SlideIncludeKey, string> = {
  examples: 'Worked examples',
  diagrams: 'Diagrams',
  questions: 'Check-for-understanding questions',
  activity: 'Class activity',
  blackboardSummary: 'Blackboard summary',
  speakerNotes: 'Speaker notes',
};

export const DEFAULT_SLIDE_INCLUDE: SlideInclude = {
  examples: true, diagrams: true, questions: true, activity: true, blackboardSummary: true, speakerNotes: true,
};

export interface SlideQuestion {
  type: 'mcq' | 'true_false' | 'short_answer';
  prompt: string;
  options?: string[];
  answer: string;
}

export interface SlideDiagram {
  type: Exclude<LearningRepresentationType, 'verbal_explanation'>;
  data: LearningRepresentationData;
}

export interface Slide {
  id: string;
  layout: SlideLayout;
  title: string;
  bullets?: string[];
  body?: string;
  question?: SlideQuestion;
  reveal?: boolean;
  notes?: string;
  diagram?: SlideDiagram;
}

export interface SlideDeck {
  version: 1;
  theme: SlideTheme;
  aspect: '16:9';
  meta: {
    grade: string;
    subject: string;
    language: string;
    topic: string;
    source: 'topic' | 'pages' | 'lesson_plan';
    sourceResourceId?: string;
  };
  slides: Slide[];
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/**
 * Reads a deck from a resource's `structured` string. Returns null for anything this build can't draw safely (bad JSON,
 * another version, an unknown layout or theme, missing titles), so callers fall back to the server-rendered Markdown.
 * Shape checks only; the server validated the deck before storing it.
 */
export function parseDeck(structured: string | null | undefined): SlideDeck | null {
  if (typeof structured !== 'string' || !structured) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(structured);
  } catch {
    return null;
  }
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.meta) || !Array.isArray(raw.slides) || raw.slides.length === 0) {
    return null;
  }
  if (!(SLIDE_THEMES as readonly unknown[]).includes(raw.theme)) return null;
  const slidesOk = raw.slides.every((s) => isObject(s)
    && typeof s.id === 'string'
    && typeof s.title === 'string'
    && (SLIDE_LAYOUTS as readonly unknown[]).includes(s.layout)
    && (s.bullets === undefined || isStringArray(s.bullets))
    && (s.body === undefined || typeof s.body === 'string')
    && (s.notes === undefined || typeof s.notes === 'string')
    && (s.question === undefined || (isObject(s.question)
      && typeof s.question.prompt === 'string'
      && typeof s.question.answer === 'string'
      && (s.question.options === undefined || isStringArray(s.question.options))))
    && (s.diagram === undefined || (isObject(s.diagram) && typeof s.diagram.type === 'string' && isObject(s.diagram.data))));
  return slidesOk ? (raw as unknown as SlideDeck) : null;
}

// ---- Generation (nothing is persisted; the teacher saves explicitly) ----

interface CommonGenerateInput {
  grade?: string;
  subject?: string;
  language?: string;
  length: SlideLength;
  include: SlideInclude;
  instructions?: string;
}

export interface GenerateSlidesInput extends CommonGenerateInput {
  topic: string;
}

export interface GenerateSlidesFromPlanInput extends CommonGenerateInput {
  resourceId: string;
  /** Optional: the server falls back to the plan's title. */
  topic?: string;
}

export interface GenerateSlidesResult {
  structured: string;
  content: string;
  requestId: string;
}

/** POST /resources/generate-slides from a topic. `signal` is the Cancel button; the server stops its Gemini call too. */
export function generateSlides(input: GenerateSlidesInput, signal?: AbortSignal): Promise<GenerateSlidesResult> {
  return api<GenerateSlidesResult>('/resources/generate-slides', { method: 'POST', body: input, signal });
}

/** Same route, grounded in one of the teacher's saved lesson plans (owner-checked server-side). */
export function generateSlidesFromPlan(
  input: GenerateSlidesFromPlanInput,
  signal?: AbortSignal,
): Promise<GenerateSlidesResult> {
  return api<GenerateSlidesResult>('/resources/generate-slides', {
    method: 'POST',
    body: { ...input, source: 'lesson_plan' },
    signal,
  });
}

/** POST /resources/generate-slides-from-source: textbook pages under `files`, the request as JSON under `params`. */
export function generateSlidesFromPages(
  input: GenerateSlidesInput,
  files: File[],
  signal?: AbortSignal,
): Promise<GenerateSlidesResult> {
  const formData = new FormData();
  for (const file of files) formData.append('files', file);
  formData.append('params', JSON.stringify(input));
  return api<GenerateSlidesResult>('/resources/generate-slides-from-source', { method: 'POST', body: formData, signal });
}

// ---- Per-slide AI assist (a preview the teacher Applies; nothing is persisted) ----

export type SlideAssistAction = 'simplify' | 'regenerate';

/**
 * POST /resources/slides/assist: a revised version of one slide of `deck` (the editor's current, possibly unsaved deck,
 * sent as an object). Each call spends one unit of the slides daily budget (D18). The server keeps the slide's id,
 * layout and diagram; the reply is still model output, so it is checked here before the editor may apply it.
 */
export async function assistSlide(
  deck: SlideDeck,
  slideId: string,
  action: SlideAssistAction,
  signal?: AbortSignal,
): Promise<Slide> {
  const current = deck.slides.find((s) => s.id === slideId);
  const reply = await api<{ slide?: unknown }>('/resources/slides/assist', {
    method: 'POST',
    body: { deck, slideId, action },
    signal,
  });
  const slide = isObject(reply) ? reply.slide : undefined;
  const usable = current && isObject(slide) && slide.id === slideId && slide.layout === current.layout
    && parseDeck(JSON.stringify({ ...deck, slides: deck.slides.map((s) => (s.id === slideId ? slide : s)) })) !== null;
  if (!usable) throw new ApiError('The suggested slide could not be used. Please try again.', 502, { code: 'INVALID_AI_RESPONSE' });
  return slide as unknown as Slide;
}

// ---- Saving ----

/**
 * Saves a deck as a `slides` resource. Only the title and the deck are sent: the server derives content, class, subject
 * and language from the deck on every write.
 */
export function saveDeck(title: string, structured: string): Promise<LibraryResource> {
  return createResource({ type: 'slides', title: title.trim().slice(0, 200), structured });
}

/** A copy of a saved deck, titled "Copy of …" (cut to the server's 200-character title limit). */
export function duplicateDeck(resource: LibraryResource): Promise<LibraryResource> {
  return saveDeck(`Copy of ${resource.title}`, resource.structured ?? '');
}

/**
 * Default title for a new deck, editable before saving. A deck from a lesson plan takes the plan's title as its topic
 * (e.g. "Lesson Plan: Photosynthesis (Class 6-8)"), so a leading "Lesson Plan:" label is dropped and the class isn't
 * added a second time.
 */
export function defaultDeckTitle(topic: string, grade: string): string {
  const t = topic.trim().replace(/^lesson plan\s*[:\-–—]\s*/i, '') || 'Untitled';
  const g = grade.trim();
  const suffix = g && !t.toLowerCase().includes(g.toLowerCase()) ? ` (${g})` : '';
  return `Slides: ${t}${suffix}`.slice(0, 200);
}
