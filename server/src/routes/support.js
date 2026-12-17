// Help & Support: bug reports and lightweight feedback, plus up to SCREENSHOT_MAX_COUNT screenshots on a bug report
// (no AI-conversation opt-in yet; see docs/help-support-architecture.md). Contact Support is a client-side WhatsApp
// link. POST /support/tickets makes no LLM call and has no per-user daily budget; the shared per-IP limiter in
// index.js bounds it, as with POST /feedback in routes/queries.js. The screenshot upload is a separate route, same
// split as POST/DELETE /auth/me/avatar being separate from the user-update route (routes/avatar.js).
const express = require('express');
const multer = require('multer');
const { z } = require('zod');

const { prisma } = require('../lib/db');
const { asyncHandler } = require('../lib/asyncHandler');
const { authRequired } = require('../middleware/auth');
const { readHelpSupportFlags } = require('../lib/flags');
const { sniffMimeType } = require('../lib/fileValidation');

const router = express.Router();

const MAX_DESCRIPTION_LENGTH = 1000;

// Hardcoded, not env-configurable: a core Settings/Help capability, not a cost-tunable AI feature — same reasoning
// as AVATAR_MAX_FILE_SIZE_MB / AVATAR_ALLOWED_MIME_TYPES in routes/avatar.js. No SVG, no PDF, no HEIC/HEIF: a
// bug-report screenshot is always a plain raster image the client already re-encoded as JPEG before upload.
const SCREENSHOT_MAX_FILE_SIZE_MB = 5;
const SCREENSHOT_MAX_COUNT = 10;
const SCREENSHOT_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const TOO_MANY_SCREENSHOTS_MESSAGE = `You can attach up to ${SCREENSHOT_MAX_COUNT} screenshots.`;

const uploadScreenshots = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SCREENSHOT_MAX_FILE_SIZE_MB * 1024 * 1024, files: SCREENSHOT_MAX_COUNT },
}).array('screenshots', SCREENSHOT_MAX_COUNT);

/** Maps a multer error to the app's error contract — mirrors attachments/uploadGate.js's handleMulterError, which
 * has the identical LIMIT_FILE_COUNT case for Coach's own multi-file cap. */
function handleMulterError(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        error: `A screenshot is too large. Maximum size is ${SCREENSHOT_MAX_FILE_SIZE_MB}MB per file.`,
        code: 'FILE_TOO_LARGE',
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: TOO_MANY_SCREENSHOTS_MESSAGE, code: 'TOO_MANY_SCREENSHOTS' });
    }
    return res.status(400).json({ error: 'Could not process the uploaded screenshots.', code: 'UPLOAD_ERROR' });
  }
  return next(err);
}

// Closed vocabularies per ticket type, a fixed picker list like GRADES/SUBJECTS. Keep in step with BUG_CATEGORIES /
// FEEDBACK_CATEGORIES in client/src/config.ts.
const BUG_CATEGORIES = ['crash', 'connection_issue', 'slow_timeout', 'wrong_answer', 'upload_failed', 'account', 'other'];
const FEEDBACK_CATEGORIES = ['feature_request', 'suggestion', 'praise', 'other'];

// Auto-captured context: a closed set of known-safe fields (see the design doc's privacy section), each optional and
// bounded so a missing or oversized one degrades gracefully. It excludes the AI prompt/answer and screenshots, which are opt-in.
const contextSchema = z
  .object({
    route: z.string().max(200),
    buildId: z.string().max(100),
    userAgent: z.string().max(300),
    viewport: z.string().max(40),
    theme: z.enum(['light', 'dark']),
    language: z.string().max(20),
    requestId: z.string().max(100),
    grade: z.string().max(60),
    subject: z.string().max(60),
    classroomType: z.string().max(60),
  })
  .partial();

const ticketSchema = z
  .object({
    type: z.enum(['bug', 'feedback']),
    category: z.string().max(40).optional(),
    description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
    context: contextSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const validCategories = data.type === 'bug' ? BUG_CATEGORIES : FEEDBACK_CATEGORIES;
    if (!data.category || !validCategories.includes(data.category)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['category'], message: 'Please choose a valid category.' });
    }
    // A bug report needs enough to act on without a follow-up; feedback may be just a type with no message, since
    // forcing text produces empty or junk submissions.
    if (data.type === 'bug' && (!data.description || data.description.trim().length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['description'], message: 'Please describe what happened.' });
    }
  });

/**
 * Gate middleware, like routes/attachments.js's requireAttachmentsEnabled: runs before any work, so a disabled or
 * out-of-rollout request never touches the database.
 */
function requireHelpSupportEnabled() {
  return asyncHandler(async (req, res, next) => {
    const flags = readHelpSupportFlags(process.env);
    if (!flags.enabled) {
      return res.status(503).json({ error: 'This feature is not available right now.', code: 'HELP_SUPPORT_DISABLED' });
    }
    if (flags.allowedSchoolCodes.length > 0) {
      const school = await prisma.school.findUnique({ where: { id: req.user.schoolId }, select: { code: true } });
      if (!school || !flags.allowedSchoolCodes.includes(school.code)) {
        return res.status(503).json({ error: 'This feature is not available right now.', code: 'HELP_SUPPORT_DISABLED' });
      }
    }
    return next();
  });
}

// POST /api/support/tickets — file a bug report or send feedback.
router.post(
  '/support/tickets',
  authRequired,
  requireHelpSupportEnabled(),
  asyncHandler(async (req, res) => {
    const parsed = ticketSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return res.status(400).json({ error: firstIssue?.message || 'Invalid submission.' });
    }
    const { type, category, description, context } = parsed.data;

    const ticket = await prisma.supportTicket.create({
      data: {
        type,
        category,
        description: description ? description.trim() : '',
        userId: req.user.id,
        schoolId: req.user.schoolId,
        context: context ? JSON.stringify(context) : null,
      },
    });

    // Metadata-only log — never the description text, matching every other
    // route's logAiEvent-style discipline in this app.
    console.log('[support] ticket_created', { id: ticket.id, type, category, status: ticket.status });

    res.status(201).json({ success: true, id: ticket.id, status: ticket.status });
  })
);

// POST /api/support/tickets/:id/screenshot — attach up to SCREENSHOT_MAX_COUNT screenshots to a bug report, as a
// second call after creation (never required by POST /support/tickets itself). Owner-scoped: missing and not-yours
// both 404, per CLAUDE.md's rule, so this can't be used to probe which ticket ids exist or to attach to someone
// else's ticket. Can be called more than once for the same ticket (e.g. attaching a second batch later); the
// cumulative count across every call is what's capped, not just the files in one request.
router.post(
  '/support/tickets/:id/screenshot',
  authRequired,
  requireHelpSupportEnabled(),
  (req, res, next) => uploadScreenshots(req, res, (err) => handleMulterError(err, req, res, next)),
  asyncHandler(async (req, res) => {
    const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id }, select: { userId: true } });
    if (!ticket || ticket.userId !== req.user.id) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }

    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'At least one screenshot file is required.', code: 'FILE_REQUIRED' });
    }

    // Re-checked here so a second call on top of an earlier one can't together exceed the cap, even though each
    // individual request already respects it via multer's own `files` limit.
    const existingCount = await prisma.supportTicketScreenshot.count({ where: { ticketId: req.params.id } });
    if (existingCount + files.length > SCREENSHOT_MAX_COUNT) {
      return res.status(400).json({ error: TOO_MANY_SCREENSHOTS_MESSAGE, code: 'TOO_MANY_SCREENSHOTS' });
    }

    // Magic-byte sniffing, not the client-declared Content-Type, as in fileValidation.js. Atomic: if any file in the
    // batch fails, nothing from this request is persisted — the caller re-picks and resubmits the whole batch.
    const sniffed = files.map((f) => sniffMimeType(f.buffer));
    if (sniffed.some((mimeType) => !mimeType || !SCREENSHOT_ALLOWED_MIME_TYPES.includes(mimeType))) {
      return res.status(400).json({
        error: 'Unsupported file type. Please attach JPEG, PNG, or WEBP images.',
        code: 'UNSUPPORTED_FILE_TYPE',
      });
    }

    await prisma.supportTicketScreenshot.createMany({
      data: files.map((f, i) => ({
        ticketId: req.params.id,
        data: f.buffer,
        mimeType: sniffed[i],
        sizeBytes: f.buffer.length,
      })),
    });

    // Metadata-only log, same discipline as ticket_created above — never the image bytes.
    const totalBytes = files.reduce((sum, f) => sum + f.buffer.length, 0);
    console.log('[support] screenshot_attached', { id: req.params.id, count: files.length, totalBytes });

    res.status(200).json({ success: true });
  })
);

module.exports = router;
