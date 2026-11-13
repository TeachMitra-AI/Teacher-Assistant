// Teaching Slides deck document (docs/features/teaching-slides/README.md §8.3). One Zod schema validates a deck
// wherever it enters the server: the model's generated deck, and every POST/PATCH of a `slides` resource, so a
// hand-edited deck can't store arbitrary structure (D1). The model's JSON is untrusted, as with lessonPlanSchema.js.
// Layout-specific rules (which fields a layout requires and allows) are structural invariants Gemini's
// responseSchema can't express, so they live here.

const { z } = require('zod');

const { normalizeMathText } = require('./assessmentSchema');
const { MAX_META, MAX_LANGUAGE } = require('./resourceFields');
const { RENDER_SPECS, RENDERABLE_REPRESENTATION_IDS } = require('../learningRepresentation/rendering/schemas');

const SLIDE_DECK_VERSION = 1;

// The 8 fixed teaching layouts (D4).
const SLIDE_LAYOUTS = [
  'title',
  'objectives',
  'explain',
  'explain_diagram',
  'worked_example',
  'question',
  'activity',
  'summary',
];

// Provisional theme names; adding one later is additive.
const SLIDE_THEMES = ['classic_cream', 'dark_blue', 'high_contrast'];
const DEFAULT_SLIDE_THEME = 'classic_cream';

// A subset of assessmentSchema's QUESTION_TYPES that a single slide can show and reveal.
const SLIDE_QUESTION_TYPES = ['mcq', 'true_false', 'short_answer'];

const SLIDE_SOURCES = ['topic', 'pages', 'lesson_plan'];

const MIN_SLIDES = 4;
const MAX_SLIDES = 16;
const MAX_SLIDE_TITLE = 120;
const MAX_BULLETS = 6;
// Bullet length is bounded twice, like learningRepresentation/rendering/schemas.js: the prompt asks for at most
// MAX_BULLET_REQUESTED characters, and the schema accepts up to MAX_BULLET. Browser testing (2026-11-11) saw whole
// decks rejected for one bullet a little over 120; the client's auto-fit shows longer bullets without clipping
// (decision A). Tightening the request never rejects output that was previously accepted.
const MAX_BULLET_REQUESTED = 120;
const MAX_BULLET = 160;
const MAX_BODY = 500;
const MAX_NOTES = 600;
const MAX_QUESTION_PROMPT = 300;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;
const MAX_OPTION = 120;
const MAX_ANSWER = 300;
const MAX_DIAGRAMS = 2;
const MAX_TOPIC = 200;
const MAX_SOURCE_RESOURCE_ID = 60;
// Equal to MAX_STRUCTURED in routes/resources.js (not imported: that module requires this one). A generated deck is
// checked against it so the client can always save what it was given.
const MAX_DECK_JSON = 50000;
// The same deck in UTF-8 bytes (B9). MAX_DECK_JSON counts characters, but the /api/resources body limit (index.js, 64kb)
// counts bytes, and Devanagari is 3 bytes a character: a full Hindi deck passed the character cap and then failed to
// save. 60000 keeps a saved deck, its escaping inside `structured` and the title under 64kb (like classroom-artifacts).
const MAX_DECK_BYTES = 60000;

const SLIDE_ID_RE = /^[a-z0-9_-]{1,24}$/;

const text = (max) => z.string().trim().min(1).max(max);

// Fields whose presence depends on the layout. id, layout, title and notes are allowed on every slide.
const LAYOUT_FIELDS = ['bullets', 'body', 'question', 'reveal', 'diagram'];

// allowed: layout fields the slide may carry; required: fields it must carry; oneOf: at least one of these.
const LAYOUT_RULES = Object.freeze({
  title: { allowed: ['body'], required: [] },
  objectives: { allowed: ['bullets'], required: ['bullets'] },
  explain: { allowed: ['bullets', 'body'], required: ['bullets'] },
  explain_diagram: { allowed: ['bullets', 'body', 'diagram'], required: ['diagram'] },
  worked_example: { allowed: ['bullets', 'body'], required: ['body'] },
  question: { allowed: ['question', 'reveal'], required: ['question'] },
  activity: { allowed: ['bullets', 'body'], required: [], oneOf: ['bullets', 'body'] },
  summary: { allowed: ['bullets', 'body'], required: ['bullets'] },
});

const questionSchema = z
  .object({
    type: z.enum(SLIDE_QUESTION_TYPES),
    prompt: text(MAX_QUESTION_PROMPT),
    options: z.array(text(MAX_OPTION)).min(MIN_OPTIONS).max(MAX_OPTIONS).optional(),
    answer: text(MAX_ANSWER),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.type === 'mcq' && !q.options) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'A multiple-choice question needs options.' });
    }
    if (q.type !== 'mcq' && q.options) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Only a multiple-choice question has options.' });
    }
  });

// Diagram data is checked against the Learning Representation renderer's own result schema for its type, so a deck
// can only hold data the existing client views can draw.
const diagramSchema = z
  .object({
    type: z.enum(RENDERABLE_REPRESENTATION_IDS),
    data: z.unknown(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const spec = RENDER_SPECS[d.type];
    if (!spec || !spec.resultSchema.safeParse(d.data).success) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['data'], message: 'Diagram data does not match its type.' });
    }
  });

const slideSchema = z
  .object({
    id: z.string().regex(SLIDE_ID_RE),
    layout: z.enum(SLIDE_LAYOUTS),
    title: text(MAX_SLIDE_TITLE),
    bullets: z.array(text(MAX_BULLET)).min(1).max(MAX_BULLETS).optional(),
    body: text(MAX_BODY).optional(),
    question: questionSchema.optional(),
    reveal: z.boolean().optional(),
    notes: text(MAX_NOTES).optional(),
    diagram: diagramSchema.optional(),
  })
  .strict()
  .superRefine((slide, ctx) => {
    const rules = LAYOUT_RULES[slide.layout];
    if (!rules) return; // layout enum already failed
    for (const field of LAYOUT_FIELDS) {
      if (slide[field] !== undefined && !rules.allowed.includes(field)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `A ${slide.layout} slide cannot have ${field}.` });
      }
    }
    for (const field of rules.required) {
      if (slide[field] === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `A ${slide.layout} slide needs ${field}.` });
      }
    }
    if (rules.oneOf && rules.oneOf.every((field) => slide[field] === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [rules.oneOf[0]],
        message: `A ${slide.layout} slide needs ${rules.oneOf.join(' or ')}.`,
      });
    }
  });

const metaSchema = z
  .object({
    grade: z.string().trim().max(MAX_META),
    subject: z.string().trim().max(MAX_META),
    language: z.string().trim().min(1).max(MAX_LANGUAGE),
    topic: text(MAX_TOPIC),
    source: z.enum(SLIDE_SOURCES),
    sourceResourceId: z.string().trim().min(1).max(MAX_SOURCE_RESOURCE_ID).optional(),
  })
  .strict();

const slideDeckDocumentSchema = z
  .object({
    version: z.literal(SLIDE_DECK_VERSION),
    theme: z.enum(SLIDE_THEMES),
    aspect: z.literal('16:9'),
    meta: metaSchema,
    slides: z.array(slideSchema).min(MIN_SLIDES).max(MAX_SLIDES),
  })
  .strict()
  .superRefine((deck, ctx) => {
    const seen = new Set();
    deck.slides.forEach((slide, i) => {
      if (seen.has(slide.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['slides', i, 'id'], message: 'Slide ids must be unique.' });
      }
      seen.add(slide.id);
    });
    if (deck.slides.filter((s) => s.diagram !== undefined).length > MAX_DIAGRAMS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['slides'], message: `A deck can have at most ${MAX_DIAGRAMS} diagrams.` });
    }
    const json = JSON.stringify(deck);
    if (json.length > MAX_DECK_JSON || Buffer.byteLength(json, 'utf8') > MAX_DECK_BYTES) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: 'The deck is too large.' });
    }
  });

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Every free-text field of a deck, as { path, value } for latexGuard.sanitizeTextFields. Paths are dot-separated
 * ("slides.2.bullets.0", "slides.4.question.options.1"). Defensive: it runs on raw, pre-validation model output.
 * Diagram data is not walked; it is validated against RENDER_SPECS instead.
 */
function slideDeckTextFields(doc) {
  if (!isObject(doc) || !Array.isArray(doc.slides)) return [];
  const fields = [];
  const pushStr = (path, v) => {
    if (typeof v === 'string') fields.push({ path, value: v });
  };
  const pushList = (path, v) => {
    if (Array.isArray(v)) v.forEach((item, i) => pushStr(`${path}.${i}`, item));
  };

  doc.slides.forEach((slide, i) => {
    if (!isObject(slide)) return;
    const base = `slides.${i}`;
    pushStr(`${base}.title`, slide.title);
    pushList(`${base}.bullets`, slide.bullets);
    pushStr(`${base}.body`, slide.body);
    pushStr(`${base}.notes`, slide.notes);
    if (isObject(slide.question)) {
      pushStr(`${base}.question.prompt`, slide.question.prompt);
      pushList(`${base}.question.options`, slide.question.options);
      pushStr(`${base}.question.answer`, slide.question.answer);
    }
  });
  return fields;
}

// Writes `value` at a dot path from slideDeckTextFields, only where a string already is.
function setStringAtPath(doc, path, value) {
  const keys = path.split('.');
  let node = doc;
  for (let i = 0; i < keys.length - 1; i += 1) {
    node = node == null ? undefined : node[keys[i]];
    if (node == null || typeof node !== 'object') return;
  }
  const last = keys[keys.length - 1];
  if (typeof node[last] === 'string') node[last] = value;
}

/** Applies latexGuard.sanitizeTextFields' `repaired` map ({ path: text }) to the deck, in place. */
function applyDeckRepairs(doc, repaired) {
  if (!isObject(doc) || !isObject(repaired)) return doc;
  for (const [path, value] of Object.entries(repaired)) setStringAtPath(doc, path, value);
  return doc;
}

/** normalizeMathText on every text field of a raw deck (same first stage as the other generators). Returns a copy. */
function normalizeDeckMath(raw) {
  if (!isObject(raw)) return raw;
  // A JSON round-trip is a full copy here: `raw` came from JSON.parse.
  const out = JSON.parse(JSON.stringify(raw));
  for (const { path, value } of slideDeckTextFields(out)) setStringAtPath(out, path, normalizeMathText(value));
  return out;
}

/**
 * Builds a deck document from the model's `{ slides: [...] }` answer. The server owns version, theme, aspect, meta
 * and slide ids; the model owns only slide content. Empty strings/arrays/nulls are dropped (the model fills unused
 * fields with them); everything else, including unknown keys, is left for slideDeckDocumentSchema to judge.
 * Returns null when the answer has no slides array.
 * @param {unknown} raw parsed, math-normalised model output
 * @param {{grade: string, subject: string, language: string, topic: string, source: string}} meta
 */
function buildDeckFromGeneration(raw, meta) {
  if (!isObject(raw) || !Array.isArray(raw.slides)) return null;

  const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
  const slides = raw.slides.map((rawSlide, i) => {
    if (!isObject(rawSlide)) return rawSlide;
    const slide = {};
    for (const [key, value] of Object.entries(rawSlide)) {
      if (key === 'id' || isEmpty(value)) continue;
      if (key === 'question' && isObject(value)) {
        const question = {};
        for (const [qKey, qValue] of Object.entries(value)) if (!isEmpty(qValue)) question[qKey] = qValue;
        slide.question = question;
        continue;
      }
      slide[key] = value;
    }
    slide.id = `s_${String(i + 1).padStart(2, '0')}`;
    if (slide.layout === 'question') slide.reveal = true;
    return slide;
  });

  return {
    version: SLIDE_DECK_VERSION,
    theme: DEFAULT_SLIDE_THEME,
    aspect: '16:9',
    meta: { ...meta },
    slides,
  };
}

/**
 * Removes the model's `diagramIntent` from every raw slide (it is not a deck field) and returns the usable ones as
 * [{ index, type }]: only on an "explain" slide, only a renderable type, at most MAX_DIAGRAMS, in slide order.
 * Anything else the model put there is dropped, never trusted. Mutates `raw`; run it before buildDeckFromGeneration.
 * @param {unknown} raw parsed, math-normalised model output
 */
function takeDiagramIntents(raw) {
  if (!isObject(raw) || !Array.isArray(raw.slides)) return [];
  const intents = [];
  raw.slides.forEach((slide, index) => {
    if (!isObject(slide) || !Object.prototype.hasOwnProperty.call(slide, 'diagramIntent')) return;
    const type = slide.diagramIntent;
    delete slide.diagramIntent;
    if (slide.layout === 'explain' && RENDERABLE_REPRESENTATION_IDS.includes(type) && intents.length < MAX_DIAGRAMS) {
      intents.push({ index, type });
    }
  });
  return intents;
}

/** A slide's own text, the only grounding the diagram pass gives the renderer for that slide. */
function slideDiagramText(slide) {
  return [slide.body, ...(slide.bullets || []).map((b) => `- ${b}`)].filter(Boolean).join('\n');
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Renders a validated deck as Markdown for Resource.content, so Library search (title/content) and every existing
 * Markdown view keep working. Text only: the server never emits HTML, and the client's formatResponse escapes first.
 * @param {object} deck validated slideDeckDocumentSchema output
 */
function renderSlideDeckMarkdown(deck) {
  const { meta } = deck;
  const lines = [`# ${meta.topic}`, ''];
  const headerBits = [
    meta.grade ? `**Class:** ${meta.grade}` : '',
    meta.subject ? `**Subject:** ${meta.subject}` : '',
    `**Slides:** ${deck.slides.length}`,
  ].filter(Boolean);
  lines.push(headerBits.join(' · '), '');

  deck.slides.forEach((slide, i) => {
    lines.push(`## ${i + 1}. ${slide.title}`, '');
    if (slide.body) lines.push(slide.body, '');
    if (slide.bullets) lines.push(...slide.bullets.map((b) => `- ${b}`), '');
    if (slide.question) {
      lines.push(`**Question:** ${slide.question.prompt}`, '');
      if (slide.question.options) {
        lines.push(...slide.question.options.map((o, j) => `- ${OPTION_LETTERS[j]}. ${o}`), '');
      }
      lines.push(`**Answer:** ${slide.question.answer}`, '');
    }
    if (slide.notes) lines.push(`**Speaker notes:** ${slide.notes}`, '');
  });

  return lines.join('\n').trimEnd() + '\n';
}

module.exports = {
  slideDeckDocumentSchema,
  slideDeckTextFields,
  applyDeckRepairs,
  normalizeDeckMath,
  buildDeckFromGeneration,
  takeDiagramIntents,
  slideDiagramText,
  renderSlideDeckMarkdown,
  SLIDE_DECK_VERSION,
  SLIDE_LAYOUTS,
  SLIDE_THEMES,
  DEFAULT_SLIDE_THEME,
  SLIDE_QUESTION_TYPES,
  SLIDE_SOURCES,
  LAYOUT_RULES,
  MIN_SLIDES,
  MAX_SLIDES,
  MAX_SLIDE_TITLE,
  MAX_BULLETS,
  MAX_BULLET,
  MAX_BULLET_REQUESTED,
  MAX_BODY,
  MAX_NOTES,
  MAX_QUESTION_PROMPT,
  MIN_OPTIONS,
  MAX_OPTIONS,
  MAX_OPTION,
  MAX_ANSWER,
  MAX_DIAGRAMS,
  MAX_DECK_JSON,
  MAX_DECK_BYTES,
};
