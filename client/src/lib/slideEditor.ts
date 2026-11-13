// Teaching Slides editor state (Slice 4a, docs/features/teaching-slides/README.md §5.4, §8.2): a pure reducer with undo
// and redo, the layout-switch rules, and a client-side check of the deck rules so a teacher sees what to fix before Save.
// UX only: the server validates every saved deck with slideDeckDocumentSchema and stays the authority.
import { SLIDE_LAYOUTS, type Slide, type SlideDeck, type SlideLayout, type SlideQuestion, type SlideTheme } from './slides';

// ---- Mirrored from server/src/lib/slideDeckSchema.js. Pinned by server/test/slidesClientDrift.test.js; change both in
// the same commit.
export const MIN_SLIDES = 4;
export const MAX_SLIDES = 16;
export const MAX_SLIDE_TITLE = 120;
export const MAX_BULLETS = 6;
export const MAX_BULLET = 160;
export const MAX_BODY = 500;
export const MAX_NOTES = 600;
export const MAX_QUESTION_PROMPT = 300;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const MAX_OPTION = 120;
export const MAX_ANSWER = 300;
export const MAX_DIAGRAMS = 2;
export const MAX_DECK_JSON = 50000;
/** The same deck in UTF-8 bytes (B9): the server's request limit counts bytes, and Devanagari is 3 bytes a character. */
export const MAX_DECK_BYTES = 60000;
export const SLIDE_QUESTION_TYPES = ['mcq', 'true_false', 'short_answer'] as const;

type LayoutField = 'bullets' | 'body' | 'question' | 'reveal' | 'diagram';
interface LayoutRule { allowed: LayoutField[]; required: LayoutField[]; oneOf?: LayoutField[] }

export const LAYOUT_RULES: Record<SlideLayout, LayoutRule> = {
  title: { allowed: ['body'], required: [] },
  objectives: { allowed: ['bullets'], required: ['bullets'] },
  explain: { allowed: ['bullets', 'body'], required: ['bullets'] },
  explain_diagram: { allowed: ['bullets', 'body', 'diagram'], required: ['diagram'] },
  worked_example: { allowed: ['bullets', 'body'], required: ['body'] },
  question: { allowed: ['question', 'reveal'], required: ['question'] },
  activity: { allowed: ['bullets', 'body'], required: [], oneOf: ['bullets', 'body'] },
  summary: { allowed: ['bullets', 'body'], required: ['bullets'] },
};
// ---- end of mirrored values

const LAYOUT_FIELDS: LayoutField[] = ['bullets', 'body', 'question', 'reveal', 'diagram'];
const SLIDE_ID_RE = /^[a-z0-9_-]{1,24}$/;
const MAX_HISTORY = 50;

export const LAYOUT_LABELS: Record<SlideLayout, string> = {
  title: 'Title',
  objectives: 'Learning objectives',
  explain: 'Explanation',
  explain_diagram: 'Explanation + diagram',
  worked_example: 'Worked example',
  question: 'Question',
  activity: 'Activity',
  summary: 'Summary / blackboard',
};

export const THEME_LABELS: Record<SlideTheme, string> = {
  classic_cream: 'Cream (dark text)',
  dark_blue: 'Dark blue',
  high_contrast: 'High contrast',
};

export const QUESTION_TYPE_LABELS: Record<SlideQuestion['type'], string> = {
  mcq: 'Multiple choice',
  true_false: 'True / false',
  short_answer: 'Short answer',
};

export interface EditorState {
  past: SlideDeck[];
  present: SlideDeck;
  future: SlideDeck[];
  selectedId: string;
  /** The slide + field of the last text edit; a run of edits to the same field is one undo step. */
  editKey: string | null;
}

export type TextField = 'title' | 'body' | 'notes';
export type QuestionTextField = 'prompt' | 'answer';

export type EditorAction =
  | { type: 'select'; id: string }
  | { type: 'setText'; id: string; field: TextField; value: string }
  | { type: 'setBullet'; id: string; index: number; value: string }
  | { type: 'addBullet'; id: string }
  | { type: 'removeBullet'; id: string; index: number }
  | { type: 'setQuestionText'; id: string; field: QuestionTextField; value: string }
  | { type: 'setQuestionType'; id: string; questionType: SlideQuestion['type'] }
  | { type: 'setOption'; id: string; index: number; value: string }
  | { type: 'addOption'; id: string }
  | { type: 'removeOption'; id: string; index: number }
  | { type: 'setLayout'; id: string; layout: SlideLayout }
  | { type: 'setTheme'; theme: SlideTheme }
  | { type: 'move'; id: string; delta: -1 | 1 }
  | { type: 'duplicate'; id: string }
  | { type: 'remove'; id: string }
  /** An applied AI assist suggestion: the whole slide at once, one undo step. The slide keeps its id. */
  | { type: 'replaceSlide'; id: string; slide: Slide }
  | { type: 'undo' }
  | { type: 'redo' };

export function initEditor(deck: SlideDeck): EditorState {
  return { past: [], present: deck, future: [], selectedId: deck.slides[0]?.id ?? '', editKey: null };
}

const diagramCount = (deck: SlideDeck) => deck.slides.filter((s) => s.diagram !== undefined).length;

export function canRemove(deck: SlideDeck): boolean {
  return deck.slides.length > MIN_SLIDES;
}

export function canDuplicate(deck: SlideDeck, id: string): boolean {
  const slide = deck.slides.find((s) => s.id === id);
  if (!slide || deck.slides.length >= MAX_SLIDES) return false;
  return slide.diagram === undefined || diagramCount(deck) < MAX_DIAGRAMS;
}

/** The layouts a slide can switch to: "Explanation + diagram" needs a diagram, which the editor can't create. */
export function layoutsFor(slide: Slide): SlideLayout[] {
  return SLIDE_LAYOUTS.filter((l) => l !== 'explain_diagram' || slide.diagram !== undefined);
}

/** A fresh slide id in the server's id format, unique in the deck. Not security-relevant. */
export function newSlideId(deck: SlideDeck): string {
  const taken = new Set(deck.slides.map((s) => s.id));
  for (;;) {
    const id = `s_${Math.random().toString(36).slice(2, 10)}`;
    if (SLIDE_ID_RE.test(id) && !taken.has(id)) return id;
  }
}

/**
 * The slide as the new layout allows it. id, title and notes always stay; other fields stay only where the new layout
 * allows them (undo brings dropped ones back). A required field that didn't survive is seeded so the form has a place
 * to type: bullets from the old body's lines when the body was dropped, else one empty point; an empty short-answer
 * question; an empty worked-example body.
 */
export function changeLayout(slide: Slide, layout: SlideLayout): Slide {
  const rules = LAYOUT_RULES[layout];
  const next: Slide = { id: slide.id, layout, title: slide.title };
  for (const field of LAYOUT_FIELDS) {
    if (slide[field] !== undefined && rules.allowed.includes(field)) {
      (next as unknown as Record<string, unknown>)[field] = slide[field];
    }
  }
  if (slide.notes !== undefined) next.notes = slide.notes;
  const bodyDropped = slide.body !== undefined && next.body === undefined;
  const needsBullets = rules.required.includes('bullets')
    || (rules.oneOf !== undefined && rules.oneOf.every((f) => next[f] === undefined));
  if (needsBullets && next.bullets === undefined) {
    const fromBody = bodyDropped
      ? (slide.body ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, MAX_BULLETS)
      : [];
    next.bullets = fromBody.length > 0 ? fromBody : [''];
  }
  if (rules.required.includes('body') && next.body === undefined) next.body = '';
  if (rules.required.includes('question') && next.question === undefined) {
    next.question = { type: 'short_answer', prompt: '', answer: '' };
  }
  return next;
}

function withHistory(state: EditorState, present: SlideDeck, editKey: string | null = null): EditorState {
  if (editKey !== null && editKey === state.editKey) return { ...state, present };
  return {
    ...state,
    past: [...state.past, state.present].slice(-MAX_HISTORY),
    present,
    future: [],
    editKey,
  };
}

function mapSlide(deck: SlideDeck, id: string, fn: (slide: Slide) => Slide): SlideDeck {
  return { ...deck, slides: deck.slides.map((s) => (s.id === id ? fn(s) : s)) };
}

function keepSelection(deck: SlideDeck, selectedId: string): string {
  return deck.slides.some((s) => s.id === selectedId) ? selectedId : deck.slides[0]?.id ?? '';
}

export function slideEditorReducer(state: EditorState, action: EditorAction): EditorState {
  const deck = state.present;
  const edit = (id: string, fn: (slide: Slide) => Slide, editKey: string | null = null) => {
    if (!deck.slides.some((s) => s.id === id)) return state;
    return withHistory(state, mapSlide(deck, id, fn), editKey);
  };

  switch (action.type) {
    case 'select':
      return deck.slides.some((s) => s.id === action.id) ? { ...state, selectedId: action.id, editKey: null } : state;

    case 'replaceSlide':
      return edit(action.id, () => ({ ...action.slide, id: action.id }));

    case 'setText':
      return edit(action.id, (s) => ({ ...s, [action.field]: action.value }), `${action.id}:${action.field}`);

    case 'setBullet':
      return edit(
        action.id,
        (s) => ({ ...s, bullets: (s.bullets ?? []).map((b, i) => (i === action.index ? action.value : b)) }),
        `${action.id}:bullet:${action.index}`,
      );

    case 'addBullet':
      return edit(action.id, (s) => {
        const bullets = s.bullets ?? [];
        return bullets.length >= MAX_BULLETS || !LAYOUT_RULES[s.layout].allowed.includes('bullets')
          ? s
          : { ...s, bullets: [...bullets, ''] };
      });

    case 'removeBullet':
      return edit(action.id, (s) => {
        const bullets = (s.bullets ?? []).filter((_, i) => i !== action.index);
        const next: Slide = { ...s, bullets };
        if (bullets.length === 0) delete next.bullets;
        return next;
      });

    case 'setQuestionText':
      return edit(
        action.id,
        (s) => (s.question ? { ...s, question: { ...s.question, [action.field]: action.value } } : s),
        `${action.id}:question:${action.field}`,
      );

    case 'setQuestionType':
      return edit(action.id, (s) => {
        if (!s.question || s.question.type === action.questionType) return s;
        const question: SlideQuestion = { ...s.question, type: action.questionType };
        if (action.questionType === 'mcq') question.options = s.question.options ?? ['', ''];
        else delete question.options;
        return { ...s, question };
      });

    case 'setOption':
      return edit(
        action.id,
        (s) => (s.question?.options
          ? { ...s, question: { ...s.question, options: s.question.options.map((o, i) => (i === action.index ? action.value : o)) } }
          : s),
        `${action.id}:option:${action.index}`,
      );

    case 'addOption':
      return edit(action.id, (s) => (s.question?.options && s.question.options.length < MAX_OPTIONS
        ? { ...s, question: { ...s.question, options: [...s.question.options, ''] } }
        : s));

    case 'removeOption':
      return edit(action.id, (s) => (s.question?.options && s.question.options.length > MIN_OPTIONS
        ? { ...s, question: { ...s.question, options: s.question.options.filter((_, i) => i !== action.index) } }
        : s));

    case 'setLayout': {
      const slide = deck.slides.find((s) => s.id === action.id);
      if (!slide || slide.layout === action.layout || !layoutsFor(slide).includes(action.layout)) return state;
      return edit(action.id, (s) => changeLayout(s, action.layout));
    }

    case 'setTheme':
      return deck.theme === action.theme ? state : withHistory(state, { ...deck, theme: action.theme });

    case 'move': {
      const from = deck.slides.findIndex((s) => s.id === action.id);
      const to = from + action.delta;
      if (from < 0 || to < 0 || to >= deck.slides.length) return state;
      const slides = [...deck.slides];
      [slides[from], slides[to]] = [slides[to], slides[from]];
      return withHistory(state, { ...deck, slides });
    }

    case 'duplicate': {
      if (!canDuplicate(deck, action.id)) return state;
      const index = deck.slides.findIndex((s) => s.id === action.id);
      const copy: Slide = { ...(JSON.parse(JSON.stringify(deck.slides[index])) as Slide), id: newSlideId(deck) };
      const slides = [...deck.slides.slice(0, index + 1), copy, ...deck.slides.slice(index + 1)];
      return { ...withHistory(state, { ...deck, slides }), selectedId: copy.id };
    }

    case 'remove': {
      const index = deck.slides.findIndex((s) => s.id === action.id);
      if (index < 0 || !canRemove(deck)) return state;
      const slides = deck.slides.filter((s) => s.id !== action.id);
      const selectedId = state.selectedId === action.id ? slides[Math.min(index, slides.length - 1)].id : state.selectedId;
      return { ...withHistory(state, { ...deck, slides }), selectedId };
    }

    case 'undo': {
      if (state.past.length === 0) return state;
      const present = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present,
        future: [state.present, ...state.future],
        selectedId: keepSelection(present, state.selectedId),
        editKey: null,
      };
    }

    case 'redo': {
      if (state.future.length === 0) return state;
      const [present, ...future] = state.future;
      return {
        past: [...state.past, state.present].slice(-MAX_HISTORY),
        present,
        future,
        selectedId: keepSelection(present, state.selectedId),
        editKey: null,
      };
    }

    default:
      return state;
  }
}

/**
 * The deck as it is sent on Save: every string trimmed (as the server's schema trims), empty optional text, empty
 * points and empty options dropped. Never adds a field, so a deck nobody edited round-trips unchanged.
 */
export function toSaveDeck(deck: SlideDeck): SlideDeck {
  const slides = deck.slides.map((slide) => {
    const s: Slide = { ...slide, title: slide.title.trim() };
    if (s.bullets !== undefined) {
      const bullets = s.bullets.map((b) => b.trim()).filter(Boolean);
      if (bullets.length > 0) s.bullets = bullets;
      else delete s.bullets;
    }
    if (s.body !== undefined) {
      const body = s.body.trim();
      if (body) s.body = body;
      else delete s.body;
    }
    if (s.notes !== undefined) {
      const notes = s.notes.trim();
      if (notes) s.notes = notes;
      else delete s.notes;
    }
    if (s.question) {
      const q: SlideQuestion = { ...s.question, prompt: s.question.prompt.trim(), answer: s.question.answer.trim() };
      if (q.options !== undefined) q.options = q.options.map((o) => o.trim()).filter(Boolean);
      s.question = q;
    }
    return s;
  });
  return { ...deck, slides };
}

export interface DeckIssue {
  /** The slide the problem is on, or null for the whole deck. */
  slideId: string | null;
  message: string;
}

const tooLong = (what: string, max: number) => `${what} is longer than ${max} characters.`;

/**
 * What would stop the server from accepting this deck, in words a teacher can act on. Checks the deck as Save sends it
 * (toSaveDeck). Empty list = Save may proceed.
 */
export function validateDeck(deck: SlideDeck): DeckIssue[] {
  const saved = toSaveDeck(deck);
  const issues: DeckIssue[] = [];
  const add = (slideId: string | null, message: string) => issues.push({ slideId, message });

  if (saved.slides.length < MIN_SLIDES) add(null, `A deck needs at least ${MIN_SLIDES} slides.`);
  if (saved.slides.length > MAX_SLIDES) add(null, `A deck can have at most ${MAX_SLIDES} slides.`);
  if (diagramCount(saved) > MAX_DIAGRAMS) add(null, `A deck can have at most ${MAX_DIAGRAMS} diagrams.`);

  saved.slides.forEach((s) => {
    const rules = LAYOUT_RULES[s.layout];
    if (!s.title) add(s.id, 'Add a title.');
    else if (s.title.length > MAX_SLIDE_TITLE) add(s.id, tooLong('The title', MAX_SLIDE_TITLE));

    if (s.bullets) {
      if (s.bullets.length > MAX_BULLETS) add(s.id, `Use at most ${MAX_BULLETS} points.`);
      if (s.bullets.some((b) => b.length > MAX_BULLET)) add(s.id, tooLong('A point', MAX_BULLET));
    }
    if (s.body && s.body.length > MAX_BODY) add(s.id, tooLong('The text', MAX_BODY));
    if (s.notes && s.notes.length > MAX_NOTES) add(s.id, tooLong('The speaker notes', MAX_NOTES));

    if (s.question) {
      const q = s.question;
      if (!q.prompt) add(s.id, 'Write the question.');
      else if (q.prompt.length > MAX_QUESTION_PROMPT) add(s.id, tooLong('The question', MAX_QUESTION_PROMPT));
      if (!q.answer) add(s.id, 'Write the answer.');
      else if (q.answer.length > MAX_ANSWER) add(s.id, tooLong('The answer', MAX_ANSWER));
      if (q.type === 'mcq') {
        const n = q.options?.length ?? 0;
        if (n < MIN_OPTIONS || n > MAX_OPTIONS) add(s.id, `A multiple-choice question needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options.`);
        if (q.options?.some((o) => o.length > MAX_OPTION)) add(s.id, tooLong('An option', MAX_OPTION));
      }
    }

    for (const field of LAYOUT_FIELDS) {
      if (s[field] !== undefined && !rules.allowed.includes(field)) add(s.id, `This layout can't have ${field}.`);
    }
    if (rules.required.includes('bullets') && !s.bullets) add(s.id, 'Add at least one point.');
    if (rules.required.includes('body') && !s.body) add(s.id, 'Write the worked example.');
    if (rules.required.includes('question') && !s.question) add(s.id, 'Add a question.');
    if (rules.required.includes('diagram') && !s.diagram) add(s.id, 'This layout needs a diagram.');
    if (rules.oneOf && rules.oneOf.every((f) => s[f] === undefined)) add(s.id, 'Add some text or at least one point.');
  });

  if (issues.length === 0) {
    const json = JSON.stringify(saved);
    if (json.length > MAX_DECK_JSON || new TextEncoder().encode(json).length > MAX_DECK_BYTES) {
      add(null, 'The deck is too large to save.');
    }
  }
  return issues;
}

/** "Slide 3: Add a title." — an issue as one line, numbered by the slide's current position. */
export function describeIssue(deck: SlideDeck, issue: DeckIssue): string {
  if (issue.slideId === null) return issue.message;
  const n = deck.slides.findIndex((s) => s.id === issue.slideId) + 1;
  return `Slide ${n}: ${issue.message}`;
}
