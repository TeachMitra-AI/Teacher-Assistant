// Request validation for POST /api/resources/generate-slides (Teaching Slides, docs/features/teaching-slides/README.md).
// Not advertised by the AI Action Router. Closed vocabularies only: the length is a fixed choice, never a free number
// (D11: 6 and 10 are validated; 14 is paused until it passes a re-test).
// Slice 1 generates from a topic only; lesson-plan and textbook-page sources arrive in Slice 2.
const { z } = require('zod');

// Same bound and contract as generateLessonPlan.js: a free string validated against LANGUAGE_NAMES at the route.
const { MAX_LANGUAGE, MAX_META } = require('../../lib/resourceFields');

const SLIDE_LENGTHS = [6, 10];

// What the deck includes. All on by default. `diagrams` is accepted so the request shape is stable, but has no
// effect until the diagram pass lands in Slice 2.
const SLIDE_INCLUDE_KEYS = ['examples', 'diagrams', 'questions', 'activity', 'blackboardSummary', 'speakerNotes'];

const includeSchema = z
  .object(Object.fromEntries(SLIDE_INCLUDE_KEYS.map((key) => [key, z.boolean().optional().default(true)])))
  .strict();

const generateSlidesSchema = z
  .object({
    topic: z.string().trim().min(1, 'Topic is required.').max(200, 'Topic is too long.'),
    grade: z.string().trim().max(MAX_META, 'Grade is too long.').optional().default(''),
    subject: z.string().trim().max(MAX_META, 'Subject is too long.').optional().default(''),
    language: z.string().trim().max(MAX_LANGUAGE).optional().default('en'),
    length: z.union(SLIDE_LENGTHS.map((n) => z.literal(n)), {
      error: `Length must be one of ${SLIDE_LENGTHS.join(', ')}.`,
    }),
    // prefault, not default: Zod 4's default skips parsing, so the per-key defaults above would not apply.
    include: includeSchema.prefault({}),
    instructions: z.string().trim().max(1000, 'Additional instructions are too long.').optional().default(''),
  })
  .strict();

module.exports = {
  generateSlidesSchema,
  SLIDE_LENGTHS,
  SLIDE_INCLUDE_KEYS,
};
