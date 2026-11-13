// Request validation for the Teaching Slides routes (docs/features/teaching-slides/README.md). Not advertised by the
// AI Action Router. Closed vocabularies only: the length is a fixed choice, never a free number (D11: 6 and 10 are
// validated; 14 is paused until it passes a re-test).
// - generateSlidesSchema: POST /api/resources/generate-slides, from a topic or from one of the teacher's saved lesson
//   plans (`source: 'lesson_plan'` + `resourceId`; the route loads it owner-scoped, never trusting client text).
// - generateSlidesFromSourceSchema: the JSON `params` field of POST /api/resources/generate-slides-from-source
//   (textbook pages). The pages are the source; `topic` is the chapter name.
// - slideAssistSchema: POST /api/resources/slides/assist (one slide, Simplify or Regenerate, preview only).
const { z } = require('zod');

// Same bound and contract as generateLessonPlan.js: a free string validated against LANGUAGE_NAMES at the route.
const { MAX_LANGUAGE, MAX_META } = require('../../lib/resourceFields');

const SLIDE_LENGTHS = [6, 10];

// What the deck includes. All on by default. `diagrams` lets the model mark up to two slides for the grounded
// diagram pass (D8, D15).
const SLIDE_INCLUDE_KEYS = ['examples', 'diagrams', 'questions', 'activity', 'blackboardSummary', 'speakerNotes'];

// Sources this route takes in JSON. Textbook pages are multipart and have their own route.
const SLIDE_REQUEST_SOURCES = ['topic', 'lesson_plan'];

const SLIDE_ASSIST_ACTIONS = ['simplify', 'regenerate'];

// Same bound as routes/resources.js MAX_SOURCE_ID.
const MAX_RESOURCE_ID = 60;

const includeSchema = z
  .object(Object.fromEntries(SLIDE_INCLUDE_KEYS.map((key) => [key, z.boolean().optional().default(true)])))
  .strict();

const topicField = () => z.string().trim().min(1, 'Topic is required.').max(200, 'Topic is too long.');

// Fields shared by every generation request.
const commonFields = {
  grade: z.string().trim().max(MAX_META, 'Grade is too long.').optional().default(''),
  subject: z.string().trim().max(MAX_META, 'Subject is too long.').optional().default(''),
  language: z.string().trim().max(MAX_LANGUAGE).optional().default('en'),
  length: z.union(SLIDE_LENGTHS.map((n) => z.literal(n)), {
    error: `Length must be one of ${SLIDE_LENGTHS.join(', ')}.`,
  }),
  // prefault, not default: Zod 4's default skips parsing, so the per-key defaults above would not apply.
  include: includeSchema.prefault({}),
  instructions: z.string().trim().max(1000, 'Additional instructions are too long.').optional().default(''),
};

const generateSlidesSchema = z
  .object({
    source: z.enum(SLIDE_REQUEST_SOURCES).optional().default('topic'),
    // Optional for a lesson plan: the route falls back to the plan's title.
    topic: z.string().trim().max(200, 'Topic is too long.').optional().default(''),
    resourceId: z.string().trim().min(1).max(MAX_RESOURCE_ID).optional(),
    ...commonFields,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.source === 'topic' && !data.topic) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['topic'], message: 'Topic is required.' });
    }
    if (data.source === 'topic' && data.resourceId !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resourceId'], message: 'A topic deck takes no resourceId.' });
    }
    if (data.source === 'lesson_plan' && data.resourceId === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resourceId'], message: 'Choose a lesson plan.' });
    }
  });

const generateSlidesFromSourceSchema = z
  .object({
    topic: topicField(),
    ...commonFields,
  })
  .strict();

// The deck is the client's current (possibly unsaved) deck; the route validates it with slideDeckDocumentSchema.
// Sent as an object, not a JSON string, so a full-size deck fits the 64kb /api/resources body limit.
const slideAssistSchema = z
  .object({
    deck: z.record(z.string(), z.unknown()),
    slideId: z.string().trim().min(1).max(24),
    action: z.enum(SLIDE_ASSIST_ACTIONS),
  })
  .strict();

module.exports = {
  generateSlidesSchema,
  generateSlidesFromSourceSchema,
  slideAssistSchema,
  SLIDE_LENGTHS,
  SLIDE_INCLUDE_KEYS,
  SLIDE_REQUEST_SOURCES,
  SLIDE_ASSIST_ACTIONS,
};
